package com.twiiiins.newsletter;

import com.twiiiins.dto.request.*;
import com.twiiiins.dto.NewsDto;
import com.twiiiins.entity.User;
import com.twiiiins.repository.*;
import com.twiiiins.service.NewsService;
import com.twiiiins.security.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.http.MediaType;
import java.time.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:newsletter;MODE=MySQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.driver-class-name=org.h2.Driver", "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.jpa.database-platform=org.hibernate.dialect.H2Dialect", "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
    "spring.jpa.hibernate.ddl-auto=create-drop", "app.newsletter.worker-initial-delay=86400000", "app.newsletter.enabled=false"
})
@AutoConfigureMockMvc
class NewsletterIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired NewsService news;
    @Autowired NewsRepository newsRepository;
    @Autowired SubscriptionService subscriptions;
    @Autowired SubscriberRepository subscribers;
    @Autowired MailingService mailingService;
    @Autowired MailingRepository mailings;
    @Autowired DeliveryRepository deliveries;
    @Autowired MailAttemptRepository attempts;
    @Autowired NewsletterWorker worker;
    @Autowired NewsletterRetention retention;
    @Autowired NewsletterQueue queue;
    @Autowired NewsletterSettings settings;
    @Autowired MailGateRepository gates;
    @Autowired UserRepository users;
    @Autowired PasswordEncoder passwords;
    @Autowired AdminSessionRepository sessions;
    @Autowired NewsletterContent content;
    @Autowired SignupCounts signupCounts;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    @MockBean JavaMailSender sender;
    @org.springframework.boot.test.mock.mockito.SpyBean NewsletterTurnstile turnstile;

    @BeforeEach void setup() {
        deliveries.deleteAll(); attempts.deleteAll(); mailings.deleteAll(); subscribers.deleteAll(); newsRepository.deleteAll(); sessions.deleteAll();
        settings.setEnabled(true); settings.setSmtpHost("localhost"); settings.setTokenKey("test-key-for-local-tests-only-123456789");
        settings.setFrom("news@example.com"); settings.setReplyTo("reply@example.com"); settings.setOperator("TWIIIINS Test Operator");
        settings.setPublicUrl("https://example.com"); settings.setPerMinute(10); settings.setDailyLimit(300); settings.setTestRecipients(List.of("admin@example.com"));
        settings.setTurnstileSiteKey(""); settings.setTurnstileSecretKey("");
        MailGate gate = gates.findById(1L).orElseGet(MailGate::new); gate.setPaused(false); gate.setReason(null); gates.save(gate);
        when(sender.createMimeMessage()).thenAnswer(i -> new MimeMessage(Session.getInstance(new Properties())));
    }
    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void draftImageUploadDoesNotRequireOrSaveANewsDraft() throws Exception {
        byte[] png = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfsUAAAAASUVORK5CYII=");
        var image = new org.springframework.mock.web.MockMultipartFile("files", "test.png", "image/png", png);
        mvc.perform(multipart("/api/admin/newsletter/images").file(image))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(1));
        assertEquals(0, newsRepository.count()); assertEquals(0, deliveries.count());
    }
    @Test void newsletterImageUploadRequiresAuthentication() throws Exception {
        var image = new org.springframework.mock.web.MockMultipartFile("files", "test.png", "image/png", new byte[]{1});
        mvc.perform(multipart("/api/admin/newsletter/images").file(image)).andExpect(status().isUnauthorized());
    }
    @Test void publicStatusOnlyExposesAvailabilityAndDiagnosticsRequireAuthentication() throws Exception {
        settings.setEnabled(false);
        String body = mvc.perform(get("/api/newsletter/status"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.available").value(false))
            .andReturn().getResponse().getContentAsString();
        assertEquals(1, json.readTree(body).get("data").size());
        assertFalse(body.contains(settings.getTokenKey()));
        mvc.perform(get("/api/admin/newsletter/settings")).andExpect(status().isUnauthorized());
    }
    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void administratorGetsIssueCodesButNoTokenOrSmtpValues() throws Exception {
        settings.setEnabled(false);
        settings.setSmtpHost("");
        String body = mvc.perform(get("/api/admin/newsletter/settings"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.configurationIssues[0]").value("NEWSLETTER_DISABLED"))
            .andExpect(jsonPath("$.data.configurationIssues[1]").value("SMTP_HOST_MISSING"))
            .andExpect(jsonPath("$.data.tokenKey").doesNotExist())
            .andExpect(jsonPath("$.data.smtpHost").doesNotExist())
            .andReturn().getResponse().getContentAsString();
        assertFalse(body.contains(settings.getTokenKey()));
        verifyNoInteractions(sender);
    }
    @Test void subscriptionActivatesImmediatelyQueuesOneWelcomeAndRecordsConsent() throws Exception {
        mvc.perform(post("/api/newsletter/subscribe").contentType(MediaType.APPLICATION_JSON)
            .content("{\"email\":\"instant@example.com\",\"language\":\"de\",\"consent\":false}"))
            .andExpect(status().isBadRequest());
        assertEquals(0, subscribers.count());
        mvc.perform(post("/api/newsletter/subscribe").contentType(MediaType.APPLICATION_JSON)
            .content("{\"email\":\"instant@example.com\",\"language\":\"de\",\"consent\":true}"))
            .andExpect(status().isOk());
        Subscriber subscriber = subscribers.findByEmail("instant@example.com").orElseThrow();
        assertEquals("ACTIVE", subscriber.getStatus()); assertEquals("de", subscriber.getLanguage());
        assertNotNull(subscriber.getConsentAt()); assertEquals("newsletter-v2-single-opt-in", subscriber.getConsentVersion());
        assertNull(subscriber.getConfirmationContext()); assertNull(subscriber.getConfirmationHash()); assertNull(subscriber.getConfirmationExpires());
        assertEquals("WELCOME", deliveries.findAll().get(0).getKind());
        subscriptions.subscribe(" INSTANT@example.com ", "de");
        assertEquals(1, subscribers.count()); assertEquals(1, deliveries.count());
        NewsletterWorker.Envelope welcome = worker.claim();
        assertTrue(welcome.title().contains("Willkommen")); assertTrue(welcome.html().contains("Vielen Dank"));
        assertTrue(welcome.html().contains("/newsletter/unsubscribe?token=")); assertFalse(welcome.html().contains("/newsletter/confirm"));
        assertNotNull(welcome.unsubscribe());
        assertFalse(welcome.html().contains("(preview)")); assertFalse(welcome.html().contains("(Vorschau)"));
        queue.finish(welcome.id(), NewsletterQueue.Outcome.FAILED, "SMTP_TEMPORARY");
        assertEquals("ACTIVE", subscribers.findById(subscriber.getId()).orElseThrow().getStatus());
    }
    @Test void legacyPendingSignupCanSubscribeImmediatelyAndInvalidatesOldConfirmation() {
        Subscriber pending = legacyPending("pending@example.com", "de");
        String oldToken = Tokens.sign(pending.getConfirmationContext(), settings.getTokenKey());
        subscriptions.subscribe(pending.getEmail(), "de");
        Subscriber current = subscribers.findById(pending.getId()).orElseThrow();
        assertEquals("ACTIVE", current.getStatus()); assertNull(current.getConfirmationContext());
        assertThrows(IllegalArgumentException.class, () -> subscriptions.confirm(oldToken));
        assertEquals("WELCOME", deliveries.findAll().get(0).getKind());
    }
    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void adminRestoresAnActiveSubscriberWithoutReleasingOldDeliveries() throws Exception {
        Subscriber subscriber = active("restore@example.com", "de");
        var draft = draft();
        Mailing previous = mailingService.send(draft.getId(), draft.getVersion());
        String path = "/api/admin/newsletter/subscribers/" + subscriber.getId();

        mvc.perform(post(path + "/exclude")).andExpect(status().isOk());
        mvc.perform(post(path + "/exclude")).andExpect(status().isOk());
        mvc.perform(get("/api/admin/newsletter/subscribers").param("status", "EXCLUDED"))
            .andExpect(jsonPath("$.data[0].restoreStatus").value("ACTIVE"));
        mvc.perform(post(path + "/restore")).andExpect(status().isOk())
            .andExpect(jsonPath("$.data.status").value("ACTIVE"))
            .andExpect(jsonPath("$.data.language").value("de"));

        assertEquals(2, deliveries.count());
        assertEquals(2, deliveries.findByStatus("SKIPPED").size());
        assertEquals("SKIPPED", deliveries.findByMailingIdOrderByIdAsc(previous.getId()).get(0).getStatus());
        assertNull(worker.claim());
        var next = draft();
        assertEquals(1, mailingService.send(next.getId(), next.getVersion()).getTotalCount());
        subscriptions.unsubscribe(subscriptions.unsubscribeToken(subscriber));
        assertEquals("UNSUBSCRIBED", subscribers.findById(subscriber.getId()).orElseThrow().getStatus());
    }

    @Test void restoreRespectsOptOutsAndLegacyExclusionsAndRequiresAnAdmin() throws Exception {
        Subscriber subscriber = active("opt-out@example.com", "en");
        String token = subscriptions.unsubscribeToken(subscriber);
        subscriptions.exclude(subscriber.getId());
        mvc.perform(post("/api/admin/newsletter/subscribers/" + subscriber.getId() + "/restore"))
            .andExpect(status().isUnauthorized());
        subscriptions.unsubscribe(token);
        assertEquals("UNSUBSCRIBED", subscriptions.restoreExcluded(subscriber.getId()).getStatus());
        subscriptions.exclude(subscriber.getId());
        assertEquals("UNSUBSCRIBED", subscriptions.restoreExcluded(subscriber.getId()).getStatus());

        Subscriber legacy = active("legacy-excluded@example.com", "en");
        legacy.setStatus("EXCLUDED");
        subscribers.saveAndFlush(legacy);
        assertEquals("UNSUBSCRIBED", subscriptions.restoreExcluded(legacy.getId()).getStatus());

        Subscriber pending = legacyPending("pending-restore@example.com", "de");
        subscriptions.exclude(pending.getId());
        assertEquals("PENDING", subscriptions.restoreExcluded(pending.getId()).getStatus());
    }

    @Test void welcomeEmailsUseTheChosenLanguageAndAWorkingPersonalUnsubscribeLink() {
        for (String language : List.of("en", "de")) {
            Subscriber subscriber = active(language + "@example.com", language);
            NewsletterWorker.Envelope envelope = worker.claim();
            assertNotNull(envelope);
            assertTrue(envelope.html().contains("de".equals(language) ? "Vielen Dank für Ihr Abonnement" : "Thank you for subscribing"));
            assertFalse(envelope.html().contains("/newsletter/confirm"));
            queue.finish(envelope.id(), NewsletterQueue.Outcome.ACCEPTED, null);
            String token = java.net.URI.create(envelope.unsubscribe()).getRawQuery().split("&")[0].substring("token=".length());
            subscriptions.unsubscribe(token);
            assertEquals("UNSUBSCRIBED", subscribers.findById(subscriber.getId()).orElseThrow().getStatus());
        }
    }
    @Test void welcomeIsSkippedAfterUnsubscribeAndExcludedAddressesStayExcluded() {
        Subscriber subscriber = active("welcome@example.com", "en");
        subscriptions.unsubscribe(subscriptions.unsubscribeToken(subscriber));
        assertNull(worker.claim());
        assertEquals("SKIPPED", deliveries.findAll().get(0).getStatus());
        subscriptions.exclude(subscriber.getId()); subscriptions.subscribe(subscriber.getEmail(), "de");
        assertEquals("EXCLUDED", subscribers.findById(subscriber.getId()).orElseThrow().getStatus());
        assertEquals(1, deliveries.count());
    }
    @Test void localMailboxHintIsHiddenForPublicDeploymentsAndInvalidUrls() {
        settings.setLocalMailboxUrl("http://localhost:8025");
        assertEquals("", settings.localMailboxUrl());
        settings.setPublicUrl("http://localhost:5173");
        assertEquals("http://localhost:8025", settings.localMailboxUrl());
        settings.setLocalMailboxUrl("javascript:alert(1)"); assertEquals("", settings.localMailboxUrl());
        settings.setLocalMailboxUrl("");
    }
    NewsDto draft() {
        NewsCreateRequest request = new NewsCreateRequest(); request.setDate(LocalDate.now()); request.setTitle("English title"); request.setTitleDe("Deutscher Titel");
        request.setBodyEn("<p>Hello <strong>friends</strong></p><script>alert(1)</script><a href='javascript:alert(1)'>bad</a>");
        request.setBodyDe("<h2>Hallo</h2><p>Neuigkeiten</p>"); request.setVideoUrls(List.of("https://example.com/video"));
        return news.createNews(request);
    }
    Subscriber active(String email, String lang) {
        subscriptions.subscribe(email, lang);
        Subscriber subscriber = subscribers.findByEmail(email).orElseThrow();
        return subscribers.findById(subscriber.getId()).orElseThrow();
    }
    Subscriber legacyPending(String email, String language) {
        Subscriber subscriber = new Subscriber(); subscriber.setEmail(email); subscriber.setPendingLanguage(language);
        subscribers.saveAndFlush(subscriber);
        String context = "confirm|" + subscriber.getId() + "|legacy|" + language;
        subscriber.setConfirmationContext(context); subscriber.setConfirmationHash(Tokens.hash(Tokens.sign(context, settings.getTokenKey())));
        subscriber.setConfirmationExpires(Instant.now().plusSeconds(86400));
        return subscribers.saveAndFlush(subscriber);
    }
    void clearNotificationJobs() { deliveries.deleteAll(); }
    void tickQueuedMail() {
        // Exercise SMTP with explicitly due jobs, independent of database timestamp rounding.
        for (Delivery delivery : deliveries.findByStatus("WAITING")) {
            delivery.setNextAttempt(Instant.now().minusSeconds(1)); deliveries.save(delivery);
        }
        worker.tick();
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void manualNewsCrudPublishesImmediatelyWithoutMailAndKeepsDescriptionCurrent() throws Exception {
        String response = mvc.perform(post("/api/media/news").contentType(MediaType.APPLICATION_JSON)
            .content("{\"date\":\"2026-10-07\",\"title\":\"Regular news\",\"description\":\"First description\",\"source\":\"NEWSLETTER\"}"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.data.source").value("NEWS"))
            .andExpect(jsonPath("$.data.status").value("PUBLISHED")).andReturn().getResponse().getContentAsString();
        long id = json.readTree(response).path("data").path("id").asLong();
        mvc.perform(get("/api/media/news").param("title", "Regular").param("startDate", "2026-10-07"))
            .andExpect(jsonPath("$.data.length()").value(1));
        byte[] png = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfsUAAAAASUVORK5CYII=");
        var image = new org.springframework.mock.web.MockMultipartFile("files", "test.png", "image/png", png);
        mvc.perform(multipart("/api/media/news/" + id + "/images").file(image))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.imageUrls.length()").value(1));
        var item = news.adminGet(id);
        mvc.perform(put("/api/media/news/" + id).contentType(MediaType.APPLICATION_JSON)
            .content("{\"date\":\"2026-10-07\",\"title\":\"Updated regular news\",\"description\":\"New <text>\",\"imageUrls\":[],\"version\":" + item.getVersion() + "}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.source").value("NEWS"))
            .andExpect(jsonPath("$.data.imageUrls.length()").value(0));
        mvc.perform(get("/api/media/news/" + id)).andExpect(jsonPath("$.data.body").value("<p>New &lt;text&gt;</p>"));
        assertEquals(0, deliveries.count()); assertEquals(0, mailings.count());
        mvc.perform(delete("/api/media/news/" + id)).andExpect(status().is2xxSuccessful());
        assertFalse(newsRepository.existsById(id));
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void newsPublicationWorksWithoutSmtpAndManualDescriptionCanBeCleared() throws Exception {
        settings.setEnabled(false);
        String response = mvc.perform(post("/api/media/news").contentType(MediaType.APPLICATION_JSON)
            .content("{\"date\":\"2026-10-30\",\"title\":\"Manual announcement\",\"description\":\"Original\"}"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.data.status").value("PUBLISHED"))
            .andReturn().getResponse().getContentAsString();
        long id = json.readTree(response).path("data").path("id").asLong();
        mvc.perform(put("/api/media/news/" + id).contentType(MediaType.APPLICATION_JSON)
            .content("{\"date\":\"2026-10-30\",\"title\":\"Manual announcement\",\"description\":\"\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.description").value(""));
        mvc.perform(get("/api/media/news/" + id)).andExpect(status().isOk())
            .andExpect(jsonPath("$.data.body").value("<p></p>"));
        NewsDto newsletter = draft();
        mvc.perform(post("/api/admin/news/" + newsletter.getId() + "/publish"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.status").value("PUBLISHED"));
        mvc.perform(get("/api/media/news")).andExpect(jsonPath("$.data.length()").value(2));
        assertEquals(0, deliveries.count()); assertEquals(0, mailings.count());
        verifyNoInteractions(sender);
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void sourceFiltersAndApiGuardsSeparateGeneralNewsFromNewsletters() throws Exception {
        NewsDto newsletter = draft();
        NewsCreateRequest request = new NewsCreateRequest(); request.setDate(LocalDate.now()); request.setTitle("Manual");
        NewsDto manual = news.createManualNews(request);
        assertEquals("NEWSLETTER", newsletter.getSource());
        mvc.perform(get("/api/admin/news").param("source", "NEWSLETTER"))
            .andExpect(jsonPath("$.data.length()").value(1)).andExpect(jsonPath("$.data[0].id").value(newsletter.getId()));
        mvc.perform(get("/api/admin/news").param("source", "NEWS"))
            .andExpect(jsonPath("$.data.length()").value(1)).andExpect(jsonPath("$.data[0].id").value(manual.getId()));
        mvc.perform(get("/api/admin/news").param("source", "invalid")).andExpect(status().isBadRequest());
        String update = "{\"date\":\"2026-10-07\",\"title\":\"Cannot overwrite\"}";
        mvc.perform(put("/api/media/news/" + newsletter.getId()).contentType(MediaType.APPLICATION_JSON).content(update)).andExpect(status().isConflict());
        mvc.perform(delete("/api/media/news/" + newsletter.getId())).andExpect(status().isConflict());
        var image = new org.springframework.mock.web.MockMultipartFile("files", "test.png", "image/png", new byte[]{1});
        mvc.perform(multipart("/api/media/news/" + newsletter.getId() + "/images").file(image)).andExpect(status().isConflict());
        mvc.perform(put("/api/admin/news/" + manual.getId()).contentType(MediaType.APPLICATION_JSON).content(update)).andExpect(status().isConflict());
        mvc.perform(delete("/api/admin/news/" + manual.getId())).andExpect(status().isConflict());
        mvc.perform(post("/api/admin/news/" + manual.getId() + "/publish")).andExpect(status().isConflict());
        mvc.perform(post("/api/admin/news/" + manual.getId() + "/send").contentType(MediaType.APPLICATION_JSON).content("{\"version\":" + manual.getVersion() + "}")).andExpect(status().isConflict());
        mvc.perform(multipart("/api/admin/news/" + manual.getId() + "/images").file(image)).andExpect(status().isConflict());
        assertEquals(0, deliveries.count());
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void newsletterPublicationUpdatesTheSamePublicEntryWithoutDuplicatingIt() throws Exception {
        NewsDto item = draft();
        mvc.perform(get("/api/media/news")).andExpect(jsonPath("$.data.length()").value(0));
        for (int i = 0; i < 2; i++) mvc.perform(post("/api/admin/news/" + item.getId() + "/publish")).andExpect(status().isOk());
        mvc.perform(get("/api/media/news")).andExpect(jsonPath("$.data.length()").value(1))
            .andExpect(jsonPath("$.data[0].source").value("NEWSLETTER")).andExpect(jsonPath("$.data[0].id").value(item.getId()));
        NewsUpdateRequest update = new NewsUpdateRequest(); update.setBodyEn("<p>Changed online</p>"); news.updateNews(item.getId(), update);
        mvc.perform(get("/api/media/news/" + item.getId())).andExpect(jsonPath("$.data.body").value("<p>Changed online</p>"));
        assertEquals(1, newsRepository.count()); assertEquals(0, mailings.count());
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void subscriberListShowsChosenLanguageDatesAndFiltersWithoutInternalTokens() throws Exception {
        active("active@example.com", "en");
        legacyPending("pending@example.com", "de");
        mvc.perform(get("/api/admin/newsletter/subscribers"))
            .andExpect(jsonPath("$.data.length()").value(2)).andExpect(jsonPath("$.data[0].createdAt").isNotEmpty())
            .andExpect(jsonPath("$.data[0].confirmationContext").doesNotExist())
            .andExpect(jsonPath("$.data[0].confirmationExpires").doesNotExist())
            .andExpect(jsonPath("$.data[0].unsubscribeVersion").doesNotExist());
        mvc.perform(get("/api/admin/newsletter/subscribers").param("language", "de").param("status", "PENDING").param("search", " PENDING@ "))
            .andExpect(jsonPath("$.data.length()").value(1)).andExpect(jsonPath("$.data[0].email").value("pending@example.com"));
        var excluded = subscribers.findByEmail("active@example.com").orElseThrow(); subscriptions.exclude(excluded.getId());
        mvc.perform(get("/api/admin/newsletter/subscribers").param("status", "EXCLUDED"))
            .andExpect(jsonPath("$.data.length()").value(1));
        assertTrue(subscribers.findByStatus("ACTIVE").isEmpty());
    }

    @Test void serverAuthProtectsReadsWritesAndRevokesSessions() throws Exception {
        mvc.perform(get("/api/admin/newsletter/subscribers")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/media/news").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isUnauthorized());
        User user = users.findByUsername("newsletter-test-admin").orElseGet(User::new);
        user.setUsername("newsletter-test-admin"); user.setPassword(passwords.encode("test-only-password")); users.save(user);
        String response = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"newsletter-test-admin\",\"password\":\"test-only-password\"}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String token = json.readTree(response).path("data").path("token").asText();
        assertFalse(token.isBlank()); assertTrue(sessions.existsById(Tokens.hash(token))); assertFalse(sessions.existsById(token));
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token)).andExpect(status().isOk());
        mvc.perform(get("/api/admin/news").header("Authorization", "Bearer " + token)).andExpect(status().isOk());
        var session = sessions.findById(Tokens.hash(token)).orElseThrow(); session.setExpiresAt(Instant.now().minusSeconds(1)); sessions.save(session);
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token)).andExpect(status().isUnauthorized());
        session.setExpiresAt(Instant.now().plusSeconds(60)); sessions.save(session);
        mvc.perform(post("/api/auth/logout").header("Authorization", "Bearer " + token)).andExpect(status().isOk());
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token)).andExpect(status().isUnauthorized());
    }
    @Test void draftIsPrivateAndHtmlIsSanitized() throws Exception {
        NewsDto item = draft();
        assertFalse(item.getBodyEn().contains("<script")); assertFalse(item.getBodyEn().contains("javascript:")); assertTrue(item.getBodyEn().contains("<strong>"));
        assertTrue(news.getAllNews().isEmpty());
        mvc.perform(get("/api/media/news/" + item.getId())).andExpect(status().isNotFound());
        mvc.perform(get("/api/media/news").param("title", "English")).andExpect(jsonPath("$.data.length()").value(0));
        news.publish(item.getId()); assertEquals(1, news.getAllNews().size());
        assertThrows(IllegalArgumentException.class, () -> content.url("//evil.example/image", settings.getPublicUrl()));
        assertThrows(IllegalArgumentException.class, () -> content.url("javascript:alert(1)", settings.getPublicUrl()));
    }
    @Test void duplicateSignupPreservesLanguageAndLegacyConfirmationLinksStillExpire() {
        Subscriber subscriber = active("person@example.com", "en");
        String originalUnsubscribe = subscriptions.unsubscribeToken(subscriber);
        subscriptions.subscribe(subscriber.getEmail(), "de");
        assertEquals("en", subscribers.findById(subscriber.getId()).orElseThrow().getLanguage());
        assertEquals(1, deliveries.count());
        subscriptions.unsubscribe(originalUnsubscribe);
        assertEquals("UNSUBSCRIBED", subscribers.findById(subscriber.getId()).orElseThrow().getStatus());
        Subscriber pending = legacyPending("legacy@example.com", "de");
        String token = Tokens.sign(pending.getConfirmationContext(), settings.getTokenKey());
        pending.setConfirmationExpires(Instant.now().minusSeconds(1)); subscribers.save(pending);
        assertThrows(IllegalArgumentException.class, () -> subscriptions.confirm(token));
        pending.setConfirmationExpires(Instant.now().plusSeconds(60)); subscribers.save(pending); subscriptions.confirm(token);
        assertEquals("ACTIVE", subscribers.findById(pending.getId()).orElseThrow().getStatus());
        assertThrows(IllegalArgumentException.class, () -> subscriptions.confirm(token));
        assertThrows(IllegalArgumentException.class, () -> subscriptions.confirm(token + "x"));
    }

    @Test void dottedGmailAliasesShareOneSubscriptionAndOtherDomainsKeepDots() {
        var gmail = active("band.fan@gmail.com", "en");
        assertFalse(subscriptions.subscribe("b.a.ndfan@gmail.com", "de"));
        assertEquals("en", subscribers.findById(gmail.getId()).orElseThrow().getLanguage());
        assertEquals(1, subscribers.count());
        assertEquals(1, deliveries.count());
        subscriptions.exclude(gmail.getId());
        assertFalse(subscriptions.subscribe("bandfan@gmail.com", "de"));
        assertTrue(subscriptions.subscribe("band.fan@example.com", "en"));
        assertTrue(subscriptions.subscribe("bandfan@example.com", "en"));
        assertEquals(3, subscribers.count());
    }

    @Test void existingUnkeyedGmailAliasesDoNotAllowAnotherSignup() {
        var active = active("b.andle.gacy@gmail.com", "en");
        jdbc.update("UPDATE newsletter_subscribers SET email_key = NULL WHERE id = ?", active.getId());
        jdbc.update("""
            INSERT INTO newsletter_subscribers (email, language, status, created_at, updated_at)
            VALUES ('ba.ndlegacy@gmail.com', 'de', 'EXCLUDED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            """);
        assertNull(worker.claim());
        assertEquals("SKIPPED", deliveries.findAll().get(0).getStatus());
        clearNotificationJobs();

        assertFalse(subscriptions.subscribe("bandlegacy@gmail.com", "de"));
        assertEquals(2, subscribers.count());
        assertEquals(0, deliveries.count());
        assertEquals("en", subscribers.findById(active.getId()).orElseThrow().getLanguage());
    }

    @Test void signupRequiresVerificationWhenConfiguredAndCountsOutcomes() throws Exception {
        var before = signupCounts.snapshot();
        settings.setTurnstileSiteKey("public-key");
        mvc.perform(get("/api/newsletter/status")).andExpect(jsonPath("$.data.available").value(false));
        settings.setTurnstileSecretKey("private-key");
        mvc.perform(get("/api/newsletter/status")).andExpect(jsonPath("$.data.available").value(true))
            .andExpect(jsonPath("$.data.turnstileSiteKey").value("public-key"));
        var signup = post("/api/newsletter/subscribe").with(request -> { request.setRemoteAddr("192.0.2.85"); return request; })
            .contentType(MediaType.APPLICATION_JSON);
        mvc.perform(signup.content("{\"email\":\"b.and@gmail.com\",\"language\":\"en\",\"consent\":true}"))
            .andExpect(status().isForbidden());
        assertEquals(0, subscribers.count());
        doReturn(NewsletterTurnstile.Result.PASSED).when(turnstile).verify("valid");
        mvc.perform(signup.content("{\"email\":\"b.and@gmail.com\",\"language\":\"en\",\"consent\":true,\"turnstileToken\":\"valid\"}"))
            .andExpect(status().isOk());
        mvc.perform(signup.content("{\"email\":\"band@gmail.com\",\"language\":\"de\",\"consent\":true,\"turnstileToken\":\"valid\"}"))
            .andExpect(status().isOk());
        assertEquals(1, subscribers.count()); assertEquals(1, deliveries.count());
        var after = signupCounts.snapshot();
        assertEquals(before.registered() + 1, after.registered());
        assertEquals(before.duplicate() + 1, after.duplicate());
        assertEquals(before.rejected() + 1, after.rejected());
    }
    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void subscriberOnlySendStaysPrivateAndKeepsItsSnapshotAfterPublication() throws Exception {
        active("private@example.com", "en"); clearNotificationJobs();
        NewsDto item = draft();
        String endpoint = "/api/admin/news/" + item.getId();
        String sendOnly = json.writeValueAsString(Map.of("version", item.getVersion(), "publishToNews", false));
        for (int i = 0; i < 2; i++) {
            mvc.perform(post(endpoint + "/send").contentType(MediaType.APPLICATION_JSON).content(sendOnly))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.publishToNews").value(false));
        }
        mvc.perform(post(endpoint + "/send").contentType(MediaType.APPLICATION_JSON)
            .content(json.writeValueAsString(Map.of("version", item.getVersion())))).andExpect(status().isConflict());
        mvc.perform(get("/api/media/news")).andExpect(jsonPath("$.data.length()").value(0));
        mvc.perform(get("/api/media/news/" + item.getId())).andExpect(status().isNotFound());
        Mailing mailing = mailings.findAllByNewsId(item.getId()).get(0);
        var queued = deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).stream().map(Delivery::getId).toList();
        assertEquals(1, queued.size());

        mvc.perform(post(endpoint + "/publish")).andExpect(status().isOk());
        mvc.perform(get("/api/media/news/" + item.getId())).andExpect(status().isOk());
        assertEquals(queued, deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).stream().map(Delivery::getId).toList());
        NewsletterWorker.Envelope envelope = worker.claim();
        assertNotNull(envelope);
        assertFalse(envelope.html().contains("View in browser"));
        assertTrue(envelope.html().contains("Unsubscribe"));
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void archivingAnEmailOnlyMailingKeepsItPrivateAndPreservesTheMailing() throws Exception {
        NewsDto item = draft();
        Mailing mailing = mailingService.send(item.getId(), item.getVersion(), false);

        mvc.perform(delete("/api/admin/news/" + item.getId())).andExpect(status().isOk());
        mvc.perform(get("/api/admin/news/" + item.getId())).andExpect(status().isOk())
            .andExpect(jsonPath("$.data.status").value("DRAFT"))
            .andExpect(jsonPath("$.data.archived").value(true));
        mvc.perform(get("/api/media/news").param("title", item.getTitle()))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));
        mvc.perform(get("/api/media/news/" + item.getId())).andExpect(status().isNotFound());

        Mailing retained = mailingService.send(item.getId(), item.getVersion(), false);
        assertEquals(mailing.getId(), retained.getId());
        assertFalse(retained.isPublishToNews());
        assertEquals(mailing.getHtmlEn(), retained.getHtmlEn());
        assertEquals(1, mailings.count());
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void sendRejectsPublishedItemsInEmailOnlyModeAndDefaultsToPublicForLegacyRequests() throws Exception {
        NewsDto published = draft();
        news.publish(published.getId());
        mvc.perform(post("/api/admin/news/" + published.getId() + "/send").contentType(MediaType.APPLICATION_JSON)
            .content(json.writeValueAsString(Map.of("version", news.adminGet(published.getId()).getVersion(), "publishToNews", false))))
            .andExpect(status().isConflict());
        assertEquals(0, mailings.count());

        NewsDto draft = draft();
        String legacyRequest = json.writeValueAsString(Map.of("version", draft.getVersion()));
        settings.setEnabled(false);
        mvc.perform(post("/api/admin/news/" + draft.getId() + "/send").contentType(MediaType.APPLICATION_JSON)
            .content(legacyRequest)).andExpect(status().isServiceUnavailable());
        mvc.perform(get("/api/media/news/" + draft.getId())).andExpect(status().isNotFound());
        assertEquals(0, mailings.count());

        settings.setEnabled(true);
        mvc.perform(post("/api/admin/news/" + draft.getId() + "/send").contentType(MediaType.APPLICATION_JSON)
            .content(legacyRequest))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.publishToNews").value(true));
        mvc.perform(get("/api/media/news/" + draft.getId())).andExpect(status().isOk());
    }

    private NewsDto bilingualDraftWithEnglishPdf() {
        NewsCreateRequest request = new NewsCreateRequest();
        request.setDate(LocalDate.now());
        request.setTitle("English title");
        request.setBodyEn("<p>Hello</p>");
        request.setTitleDe("Deutscher Titel");
        request.setBodyDe("<p>Hallo</p>");
        request.setPdfUrlEn("/uploads/file/english.pdf");
        request.setPdfFilenameEn("Programme.pdf");
        return news.createNews(request);
    }

    @Test void previewTestAndAllSubscribersUseTheSameFrozenFallbackAttachment() {
        Subscriber reader = active("reader@example.com", "de");
        clearNotificationJobs();
        NewsDto item = bilingualDraftWithEnglishPdf();
        var preview = mailingService.preview(item.getId(), "de");
        assertEquals("Deutscher Titel", preview.get("title"));
        assertEquals("/uploads/file/english.pdf", preview.get("pdfUrl"));
        assertEquals("Programme.pdf", preview.get("pdfFilename"));
        assertTrue(preview.get("html").toString().contains("Hallo"));
        mailingService.test(item.getId(), "de", "admin@example.com");
        mailingService.send(item.getId(), item.getVersion(), false);

        NewsUpdateRequest changed = new NewsUpdateRequest();
        changed.setTitle("New title");
        changed.setBodyEn("<p>New body</p>");
        changed.setPdfUrlEn("/uploads/file/new.pdf");
        changed.setPdfFilenameEn("New.pdf");
        news.updateNews(item.getId(), changed);
        reader.setLanguage("en");
        subscribers.saveAndFlush(reader);

        var test = worker.claim();
        assertEquals("[TEST] Deutscher Titel", test.title());
        assertEquals(preview.get("html"), test.html());
        assertEquals(preview.get("pdfUrl"), test.pdfUrl());
        assertEquals(preview.get("pdfFilename"), test.pdfFilename());
        queue.finish(test.id(), NewsletterQueue.Outcome.ACCEPTED, null);
        var actual = worker.claim();
        assertEquals(preview.get("title"), actual.title());
        assertTrue(actual.html().contains("Hallo"));
        assertTrue(actual.html().contains("Programme.pdf"));
        assertTrue(actual.unsubscribe().endsWith("&lang=de"));
        assertEquals(preview.get("pdfUrl"), actual.pdfUrl());
        assertEquals(preview.get("pdfFilename"), actual.pdfFilename());
        verifyNoInteractions(sender);
    }

    @Test void missingStoredPdfFailsBeforeSmtpWithoutSendingAPartialMessage() {
        active("reader@example.com", "de");
        clearNotificationJobs();
        NewsCreateRequest request = new NewsCreateRequest();
        request.setDate(LocalDate.now());
        request.setTitle("PDF issue");
        request.setPdfUrlEn("/uploads/file/" + UUID.randomUUID() + ".pdf");
        NewsDto item = news.createNews(request);
        Mailing mailing = mailingService.send(item.getId(), item.getVersion(), false);
        tickQueuedMail();
        Delivery delivery = deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).get(0);
        assertEquals("WAITING", delivery.getStatus());
        assertEquals("MAIL_PREPARATION", delivery.getErrorCode());
        assertEquals(0, attempts.count());
        verify(sender, never()).send(any(MimeMessage.class));
    }

    @Test void eachPdfKeepsItsOwnFilenameEvenWhenOneFilenameIsMissing() {
        NewsCreateRequest request = new NewsCreateRequest();
        request.setDate(LocalDate.now());
        request.setTitle("English title");
        request.setTitleDe("Deutscher Titel");
        request.setPdfUrlEn("/uploads/file/en.pdf");
        request.setPdfUrlDe("/uploads/file/de.pdf");
        request.setPdfFilenameDe("Programm.pdf");
        NewsDto item = news.createNews(request);
        Mailing mailing = mailingService.send(item.getId(), item.getVersion(), false);
        assertEquals("/uploads/file/en.pdf", mailing.getPdfUrlEn());
        assertNull(mailing.getPdfFilenameEn());
        assertFalse(mailing.getHtmlEn().contains("Programm.pdf"));
        assertEquals("/uploads/file/de.pdf", mailing.getPdfUrlDe());
        assertEquals("Programm.pdf", mailing.getPdfFilenameDe());
        assertTrue(mailing.getHtmlDe().contains("Programm.pdf"));
    }

    @Test void singleLanguageRequiresOwnContentAndDoesNotBorrowAnAttachment() {
        active("reader@example.com", "de");
        clearNotificationJobs();
        NewsDto item = bilingualDraftWithEnglishPdf();
        Mailing mailing = mailingService.send(item.getId(), item.getVersion(), false, "de", null);
        assertEquals("English title", mailing.getTitleEn());
        assertNull(mailing.getHtmlEn());
        assertNull(mailing.getPdfUrlEn());
        var actual = worker.claim();
        assertEquals("Deutscher Titel", actual.title());
        assertTrue(actual.html().contains("Hallo"));
        assertFalse(actual.html().contains("english.pdf"));
        assertNull(actual.pdfUrl());
        assertNull(actual.pdfFilename());

        NewsCreateRequest request = new NewsCreateRequest();
        request.setDate(LocalDate.now());
        request.setTitle("English title");
        request.setPdfUrlEn("/uploads/file/english.pdf");
        request.setTitleDe("Titel");
        request.setBodyDe("<p>&nbsp;</p>");
        NewsDto partial = news.createNews(request);
        assertThrows(IllegalArgumentException.class,
            () -> mailingService.send(partial.getId(), partial.getVersion(), false, "de", null));
        assertTrue(mailings.findAllByNewsId(partial.getId()).isEmpty());
        verifyNoInteractions(sender);
    }

    @Test void idempotentSnapshotUsesRecipientLanguageAndSkipsUnsubscribed() {
        Subscriber en = active("english@example.com", "en"), de = active("deutsch@example.com", "de"); clearNotificationJobs();
        NewsDto item = draft();
        Mailing mailing = mailingService.send(item.getId(), item.getVersion());
        assertEquals(mailing.getId(), mailingService.send(item.getId(), item.getVersion()).getId());
        assertEquals(2, deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).size());
        NewsUpdateRequest update = new NewsUpdateRequest(); update.setTitle("Changed title"); update.setBodyEn("<p>New content</p>"); news.updateNews(item.getId(), update);
        assertEquals("English title", mailings.findById(mailing.getId()).orElseThrow().getTitleEn());
        subscriptions.unsubscribe(subscriptions.unsubscribeToken(en));
        assertNull(worker.claim());
        NewsletterWorker.Envelope envelope = worker.claim();
        assertEquals(de.getEmail(), envelope.email()); assertEquals("Deutscher Titel", envelope.title()); assertTrue(envelope.html().contains("Hallo"));
        assertTrue(envelope.html().contains("newsId=" + item.getId())); assertTrue(envelope.html().contains("Unsub") || envelope.html().contains("Abmelden"));
        queue.finish(envelope.id(), NewsletterQueue.Outcome.ACCEPTED, null);
        news.deleteNews(item.getId()); assertTrue(news.adminGet(item.getId()).isArchived()); assertNotNull(news.getNewsById(item.getId()));
    }

    @Test void gmailRecipientsUseLatestConsentAndExcludeUncertainOrNewerOptOuts() {
        Instant now = Instant.now();
        active("first.fan@gmail.com", "en");
        legacyGmail("f.irstfan@gmail.com", "de", "ACTIVE", now.plusSeconds(60), null, now.plusSeconds(60));
        legacyGmail("firstfan@gmail.com", "en", "UNSUBSCRIBED", null, now.minusSeconds(60), now);
        active("second.fan@gmail.com", "en");
        legacyGmail("s.econdfan@gmail.com", "de", "UNSUBSCRIBED", null, null, now.plusSeconds(60));
        active("third.fan@gmail.com", "en");
        legacyGmail("t.hirdfan@gmail.com", "de", "UNSUBSCRIBED", null, now.plusSeconds(60), now.plusSeconds(60));
        clearNotificationJobs();

        NewsDto item = draft();
        Mailing mailing = mailingService.send(item.getId(), item.getVersion());
        assertEquals(1, mailing.getTotalCount());
        NewsletterWorker.Envelope envelope = worker.claim();
        assertNotNull(envelope);
        assertEquals("f.irstfan@gmail.com", envelope.email());
        assertEquals("Deutscher Titel", envelope.title());
    }

    @Test void gmailUnsubscribeFromAnotherAliasSkipsAlreadyQueuedDelivery() {
        Instant now = Instant.now();
        Subscriber otherAlias = active("another.fan@gmail.com", "en");
        legacyGmail("a.notherfan@gmail.com", "de", "ACTIVE", now.plusSeconds(60), null, now.plusSeconds(60));
        clearNotificationJobs();
        NewsDto item = draft();
        Mailing mailing = mailingService.send(item.getId(), item.getVersion());
        assertEquals(1, mailing.getTotalCount());

        subscriptions.unsubscribe(subscriptions.unsubscribeToken(otherAlias));
        assertNull(worker.claim());
        assertEquals("SKIPPED", deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).get(0).getStatus());
        assertEquals(2, subscribers.count());
        assertTrue(subscribers.findAll().stream()
            .allMatch(subscriber -> "UNSUBSCRIBED".equals(subscriber.getStatus()) && subscriber.getUnsubscribedAt() != null));
    }

    @Test void gmailResubscriptionInvalidatesPreviousLinksFromEveryAlias() {
        Instant now = Instant.now();
        Subscriber subscriber = active("re.join@gmail.com", "en");
        legacyGmail("rej.oin@gmail.com", "de", "ACTIVE", now.minusSeconds(60), null, now.minusSeconds(60));
        Subscriber alias = subscribers.findByEmail("rej.oin@gmail.com").orElseThrow();
        alias.setUnsubscribeVersion(Tokens.random());
        subscribers.saveAndFlush(alias);
        String originalLink = subscriptions.unsubscribeToken(subscriber);
        String otherLink = subscriptions.unsubscribeToken(alias);
        subscriptions.unsubscribe(otherLink);

        assertTrue(subscriptions.subscribe("rejo.in@gmail.com", "de"));
        assertThrows(IllegalArgumentException.class, () -> subscriptions.unsubscribe(originalLink));
        assertThrows(IllegalArgumentException.class, () -> subscriptions.unsubscribe(otherLink));
        Subscriber renewed = subscribers.findById(subscriber.getId()).orElseThrow();
        assertEquals("ACTIVE", renewed.getStatus());
        subscriptions.unsubscribe(subscriptions.unsubscribeToken(renewed));
        assertEquals("UNSUBSCRIBED", subscribers.findById(renewed.getId()).orElseThrow().getStatus());
    }

    @Test void gmailAdminExclusionAndRestorationApplyToTheMailboxAndRespectOptOut() {
        Instant now = Instant.now();
        Subscriber subscriber = active("ex.clude@gmail.com", "en");
        legacyGmail("exc.lude@gmail.com", "de", "ACTIVE", now.minusSeconds(60), null, now.minusSeconds(60));
        Subscriber alias = subscribers.findByEmail("exc.lude@gmail.com").orElseThrow();
        alias.setUnsubscribeVersion(Tokens.random());
        subscribers.saveAndFlush(alias);
        clearNotificationJobs();
        NewsDto item = draft();
        Mailing mailing = mailingService.send(item.getId(), item.getVersion());

        subscriptions.exclude(alias.getId());
        assertEquals(2, subscribers.findAll().stream()
            .filter(row -> "EXCLUDED".equals(row.getStatus())).count());
        assertEquals(0, mailingService.audience().total());
        subscriptions.restoreExcluded(subscriber.getId());
        assertEquals(1, mailingService.audience().total());
        assertEquals("SKIPPED", deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).get(0).getStatus());

        subscriptions.exclude(alias.getId());
        subscriptions.unsubscribe(subscriptions.unsubscribeToken(subscriber));
        subscriptions.restoreExcluded(alias.getId());
        assertEquals(2, subscribers.findAll().stream()
            .filter(row -> "UNSUBSCRIBED".equals(row.getStatus())).count());
        assertEquals(0, mailingService.audience().total());
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void confirmedAudienceUsesMailboxSelectionAndMustBeReconfirmedWhenCountsChange() throws Exception {
        Instant now = Instant.now();
        Subscriber subscriber = active("new.s@gmail.com", "en");
        legacyGmail("n.ews@gmail.com", "de", "ACTIVE", now.plusSeconds(60), null, now.plusSeconds(60));
        clearNotificationJobs();
        mvc.perform(get("/api/admin/newsletter/audience")).andExpect(status().isOk())
            .andExpect(jsonPath("$.data.total").value(1))
            .andExpect(jsonPath("$.data.en").value(0))
            .andExpect(jsonPath("$.data.de").value(1));

        subscriptions.exclude(subscriber.getId());
        NewsDto item = draft();
        String request = json.writeValueAsString(Map.of("version", item.getVersion(),
            "expectedAudience", Map.of("total", 1, "en", 0, "de", 1)));
        mvc.perform(post("/api/admin/news/" + item.getId() + "/send").contentType(MediaType.APPLICATION_JSON).content(request))
            .andExpect(status().isConflict());
        assertEquals(0, mailings.count());
        assertEquals("DRAFT", news.adminGet(item.getId()).getStatus());
        subscriptions.restoreExcluded(subscriber.getId());
        mvc.perform(post("/api/admin/news/" + item.getId() + "/send").contentType(MediaType.APPLICATION_JSON).content(request))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.totalCount").value(1));
        assertEquals("de", deliveries.findAll().get(0).getLanguage());
    }

    @Test void languageRoundsSkipPreviouslyRegisteredMailboxesEvenAfterDeliveryCleanup() {
        Subscriber english = active("english.round@gmail.com", "en");
        Subscriber german = active("german@example.com", "de");
        clearNotificationJobs();
        NewsDto item = draft();
        var englishAudience = mailingService.audience(item.getId(), "en");
        Mailing en = mailingService.send(item.getId(), item.getVersion(), false, "en", englishAudience);
        assertEquals("en", en.getAudienceLanguage());
        assertEquals(List.of(english.getId()), deliveries.findByMailingIdOrderByIdAsc(en.getId()).stream().map(Delivery::getSubscriberId).toList());
        assertEquals(en.getId(), mailingService.send(item.getId(), item.getVersion(), false, "en", englishAudience).getId());
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
            () -> mailingService.send(item.getId(), item.getVersion(), false));

        deliveries.deleteAll();
        Instant now = Instant.now().plusSeconds(60);
        legacyGmail("eng.lishround@gmail.com", "de", "ACTIVE", now, null, now);
        var germanAudience = mailingService.audience(item.getId(), "de");
        assertEquals(1, germanAudience.de());
        Mailing de = mailingService.send(item.getId(), item.getVersion(), false, "de", germanAudience);
        assertEquals("de", de.getAudienceLanguage());
        assertEquals(List.of(german.getId()), deliveries.findByMailingIdOrderByIdAsc(de.getId()).stream().map(Delivery::getSubscriberId).toList());
        assertEquals(2, mailings.findAllByNewsId(item.getId()).size());
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void languageAudienceRequiresReconfirmationWhenAMailboxChangesWithoutChangingCounts() throws Exception {
        Subscriber original = active("original@example.com", "en");
        active("german@example.com", "de");
        NewsDto item = draft();
        String audienceJson = mvc.perform(get("/api/admin/newsletter/audience")
                .param("newsId", item.getId().toString()).param("audienceLanguage", "en"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.en").value(1))
            .andExpect(jsonPath("$.data.de").value(0)).andReturn().getResponse().getContentAsString();
        subscriptions.exclude(original.getId());
        active("replacement@example.com", "en");
        String request = json.writeValueAsString(Map.of("version", item.getVersion(), "audienceLanguage", "en",
            "expectedAudience", json.readTree(audienceJson).get("data")));
        mvc.perform(post("/api/admin/news/" + item.getId() + "/send").contentType(MediaType.APPLICATION_JSON).content(request))
            .andExpect(status().isConflict());
        assertEquals(0, mailings.count());
        assertEquals("DRAFT", news.adminGet(item.getId()).getStatus());
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void dailyUsageCountsCurrentUtcDayAndReportsResetEvenWhenRemainingIsZero() throws Exception {
        Instant day = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.DAYS);
        for (Instant timestamp : List.of(day.minusNanos(1000), day, day.plusNanos(1000))) {
            MailAttempt attempt = new MailAttempt();
            attempt.setAttemptedAt(timestamp);
            attempts.save(attempt);
        }
        settings.setDailyLimit(1);
        mvc.perform(get("/api/admin/newsletter/settings")).andExpect(status().isOk())
            .andExpect(jsonPath("$.data.dailyUsage.used").value(2))
            .andExpect(jsonPath("$.data.dailyUsage.remaining").value(0))
            .andExpect(jsonPath("$.data.dailyUsage.resetsAt").value(day.plus(Duration.ofDays(1)).toString()));
    }

    @Test void gmailLegacyQueueSkipsAnAliasWhenTheSameMailboxAlreadyReceivedThatIssue() {
        Instant now = Instant.now();
        Subscriber older = active("old.queue@gmail.com", "en");
        legacyGmail("o.ldqueue@gmail.com", "de", "ACTIVE", now.plusSeconds(60), null, now.plusSeconds(60));
        clearNotificationJobs();
        NewsDto item = draft();
        Mailing mailing = mailingService.send(item.getId(), item.getVersion());
        Delivery alreadySent = new Delivery();
        alreadySent.setKind("NEWS");
        alreadySent.setMailingId(mailing.getId());
        alreadySent.setSubscriberId(older.getId());
        alreadySent.setEmail(older.getEmail());
        alreadySent.setStatus("ACCEPTED");
        deliveries.saveAndFlush(alreadySent);

        assertNull(worker.claim());
        assertEquals(List.of("SKIPPED", "ACCEPTED"), deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).stream()
            .map(Delivery::getStatus).toList());
    }

    @Test void cleaningUpAmbiguousGmailOptOutDoesNotReactivateAnotherAlias() {
        Instant now = Instant.now();
        Subscriber older = active("cleanup.fan@gmail.com", "en");
        older.setConsentAt(now.minus(Duration.ofDays(40)));
        subscribers.saveAndFlush(older);
        legacyGmail("c.leanupfan@gmail.com", "de", "UNSUBSCRIBED", null, null, now.minus(Duration.ofDays(31)));
        clearNotificationJobs();

        retention.cleanup();
        assertEquals(1, subscribers.count());
        assertEquals("UNSUBSCRIBED", subscribers.findById(older.getId()).orElseThrow().getStatus());
        assertEquals(0, mailingService.audience().total());
        NewsDto item = draft();
        assertEquals(0, mailingService.send(item.getId(), item.getVersion()).getTotalCount());
        assertTrue(subscriptions.subscribe("cleanu.pfan@gmail.com", "de"));
        assertEquals("ACTIVE", subscribers.findById(older.getId()).orElseThrow().getStatus());
    }

    private void legacyGmail(String email, String language, String status, Instant consentAt,
                             Instant unsubscribedAt, Instant updatedAt) {
        jdbc.update("""
            INSERT INTO newsletter_subscribers (email, language, status, consent_at, unsubscribed_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """, email, language, status, consentAt == null ? null : java.sql.Timestamp.from(consentAt),
            unsubscribedAt == null ? null : java.sql.Timestamp.from(unsubscribedAt),
            java.sql.Timestamp.from(updatedAt), java.sql.Timestamp.from(updatedAt));
    }
    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void removingSentNewsletterHidesAllListsButPreservesMailAndWebView() throws Exception {
        active("preserved@example.com", "en"); clearNotificationJobs();
        NewsDto item = draft();
        Mailing mailing = mailingService.send(item.getId(), item.getVersion());
        String snapshot = mailing.getHtmlEn();
        var deliveryIds = deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).stream().map(Delivery::getId).toList();
        assertTrue(news.getAllNews().stream().anyMatch(row -> row.getId().equals(item.getId())));
        mvc.perform(delete("/api/admin/news/" + item.getId())).andExpect(status().isOk());
        mvc.perform(delete("/api/admin/news/" + item.getId())).andExpect(status().isOk());
        assertTrue(news.adminGet(item.getId()).isArchived());
        assertTrue(news.getAllNews().isEmpty());
        assertTrue(news.getNewsWithFilters("English", item.getDate(), item.getDate()).isEmpty());
        for (String language : List.of("en", "de")) {
            mvc.perform(get("/api/media/news").param("lang", language))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.length()").value(0));
            mvc.perform(get("/api/media/news/" + item.getId()).param("lang", language))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.id").value(item.getId()));
        }
        assertEquals(snapshot, mailings.findById(mailing.getId()).orElseThrow().getHtmlEn());
        assertEquals(deliveryIds, deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).stream().map(Delivery::getId).toList());
        assertEquals(mailing.getId(), mailingService.send(item.getId(), news.adminGet(item.getId()).getVersion()).getId());
        assertTrue(news.getAllNews().isEmpty());
    }
    @Test void removingNewsletterFromListRequiresAuthentication() throws Exception {
        NewsDto item = draft();
        mvc.perform(delete("/api/admin/news/" + item.getId())).andExpect(status().isUnauthorized());
        assertNotNull(news.adminGet(item.getId()));
    }
    @Test void resubscribingDoesNotReceiveAnOldQueuedMailing() {
        Subscriber subscriber = active("again@example.com", "en"); clearNotificationJobs();
        NewsDto item = draft(); Mailing mailing = mailingService.send(item.getId(), item.getVersion());
        subscriptions.unsubscribe(subscriptions.unsubscribeToken(subscriber));
        subscriber = subscribers.findById(subscriber.getId()).orElseThrow(); subscriber.setRequestedAt(Instant.now().minusSeconds(601)); subscribers.save(subscriber);
        active(subscriber.getEmail(), "en");
        assertNull(worker.claim()); // old subscription version is skipped
        assertNotNull(worker.claim()); // the new subscription receives its welcome email
        assertEquals("SKIPPED", deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).get(0).getStatus());
    }
    @Test void quotaAndRestartNeverAutomaticallyResendAmbiguousMessages() {
        active("one@example.com", "en"); active("two@example.com", "de"); clearNotificationJobs();
        NewsDto item = draft(); mailingService.send(item.getId(), item.getVersion());
        settings.setPerMinute(1);
        NewsletterWorker.Envelope first = worker.claim(); assertNotNull(first); assertNull(worker.claim());
        queue.run(null);
        assertEquals("UNKNOWN", deliveries.findById(first.id()).orElseThrow().getStatus());
        assertThrows(IllegalArgumentException.class, () -> queue.retry(first.id()));
        settings.setPerMinute(10); settings.setDailyLimit(1); assertNull(worker.claim());
        settings.setDailyLimit(300); assertNotNull(worker.claim());
    }

    @Test void remainingDeliveriesResumeInTheSameMailingAfterTheUtcDayChanges() {
        active("first-day@example.com", "en");
        active("next-day@example.com", "de");
        clearNotificationJobs();
        NewsDto item = draft();
        Mailing mailing = mailingService.send(item.getId(), item.getVersion());
        settings.setDailyLimit(1);

        NewsletterWorker.Envelope first = worker.claim();
        assertNotNull(first);
        queue.finish(first.id(), NewsletterQueue.Outcome.ACCEPTED, null);
        assertNull(worker.claim());

        MailAttempt previousDay = attempts.findAll().get(0);
        previousDay.setAttemptedAt(Instant.now().truncatedTo(java.time.temporal.ChronoUnit.DAYS).minusSeconds(1));
        attempts.saveAndFlush(previousDay);

        NewsletterWorker.Envelope next = worker.claim();
        assertNotNull(next);
        assertNotEquals(first.id(), next.id());
        assertEquals(mailing.getId(), deliveries.findById(next.id()).orElseThrow().getMailingId());
        assertEquals(1, mailings.count());
    }

    @Test void failedEnvelopePreparationLeavesTheDeliveryWaitingWithoutConsumingAnAttempt() {
        active("render-failure@example.com", "en");
        Long first = deliveries.findAll().get(0).getId();
        active("healthy@example.com", "en");
        assertNull(queue.claim((delivery, subscriber) -> {
            throw new IllegalStateException("Test render failure");
        }));
        assertEquals(0, attempts.count());
        Delivery waiting = deliveries.findById(first).orElseThrow();
        assertEquals("WAITING", waiting.getStatus());
        assertNotEquals(first, worker.claim().id());
        waiting.setNextAttempt(Instant.EPOCH);
        deliveries.save(waiting);
        assertEquals(first, worker.claim().id());
        assertEquals(0, deliveries.findById(first).orElseThrow().getPreparationFailures());
    }

    @Test void preparationFailureStopsAfterThreeRetriesAndManualRetryStartsFresh() {
        active("retry@example.com", "en");
        clearNotificationJobs();
        NewsDto item = draft();
        mailingService.send(item.getId(), item.getVersion());
        Delivery delivery = deliveries.findAll().get(0);
        for (int seconds : new int[]{60, 300, 1500, 0}) {
            delivery.setNextAttempt(Instant.EPOCH);
            deliveries.save(delivery);
            Instant before = Instant.now();
            assertNull(queue.claim((d, subscriber) -> { throw new IllegalStateException(); }));
            delivery = deliveries.findById(delivery.getId()).orElseThrow();
            if (seconds > 0) {
                assertEquals("WAITING", delivery.getStatus());
                assertFalse(delivery.getNextAttempt().isBefore(before.plusSeconds(seconds).minusMillis(1)));
                assertFalse(delivery.getNextAttempt().isAfter(Instant.now().plusSeconds(seconds).plusMillis(1)));
            }
        }
        assertEquals("FAILED", delivery.getStatus());
        assertEquals(0, delivery.getAttempts());
        assertEquals(0, attempts.count());
        assertNotNull(delivery.getFinishedAt());
        assertNull(worker.claim());
        queue.retry(delivery.getId());
        assertEquals(0, deliveries.findById(delivery.getId()).orElseThrow().getPreparationFailures());
        assertNotNull(worker.claim());
    }
    @Test void smtpMessageContainsPlainAndHtmlAndSingleRecipient() throws Exception {
        Subscriber subscriber = active("mime@example.com", "de"); clearNotificationJobs();
        NewsDto item = draft(); mailingService.send(item.getId(), item.getVersion()); tickQueuedMail();
        var captor = org.mockito.ArgumentCaptor.forClass(MimeMessage.class); verify(sender).send(captor.capture());
        MimeMessage message = captor.getValue();
        message.saveChanges();
        assertEquals(1, message.getAllRecipients().length); assertEquals(subscriber.getEmail(), message.getAllRecipients()[0].toString());
        assertEquals("Deutscher Titel", message.getSubject()); assertNotNull(message.getHeader("List-Unsubscribe"));
        assertTrue(message.getContentType().startsWith("multipart/alternative"));
        assertEquals("ACCEPTED", deliveries.findAll().get(0).getStatus());
    }
    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void authFailurePausesQueueAndSafeFailureCanRetry() throws Exception {
        active("errors@example.com", "en"); clearNotificationJobs();
        NewsDto item = draft(); mailingService.send(item.getId(), item.getVersion());
        doThrow(new org.springframework.mail.MailAuthenticationException("test")).when(sender).send(any(MimeMessage.class)); tickQueuedMail();
        assertTrue(gates.findById(1L).orElseThrow().isPaused()); assertEquals("WAITING", deliveries.findAll().get(0).getStatus());
        mvc.perform(post("/api/admin/newsletter/resume")).andExpect(status().isOk());
        reset(sender); when(sender.createMimeMessage()).thenAnswer(i -> new MimeMessage(Session.getInstance(new Properties())));
        NewsletterWorker.Envelope delivery = worker.claim(); queue.finish(delivery.id(), NewsletterQueue.Outcome.FAILED, "SMTP_550");
        mvc.perform(post("/api/admin/newsletter/deliveries/" + delivery.id() + "/retry")).andExpect(status().isOk());
        assertEquals("WAITING", deliveries.findById(delivery.id()).orElseThrow().getStatus());
        Delivery due = deliveries.findById(delivery.id()).orElseThrow(); due.setNextAttempt(Instant.now().minusSeconds(1)); deliveries.save(due);
        NewsletterWorker.Envelope retry = worker.claim(); assertNotNull(retry); queue.finish(retry.id(), NewsletterQueue.Outcome.TRANSIENT, "SMTP_450");
        Delivery waiting = deliveries.findById(retry.id()).orElseThrow(); assertEquals("WAITING", waiting.getStatus()); assertTrue(waiting.getNextAttempt().isAfter(Instant.now()));
    }
    @Test void threeHundredRecipientsAreProcessedWithinQuotaWithoutDuplicates() {
        List<Subscriber> batch = new ArrayList<>();
        for (int i = 0; i < 300; i++) { Subscriber s = new Subscriber(); s.setEmail("load" + i + "@example.com"); s.setStatus("ACTIVE"); s.setLanguage(i % 2 == 0 ? "en" : "de"); batch.add(s); }
        subscribers.saveAll(batch); settings.setPerMinute(500);
        NewsDto item = draft(); Mailing mailing = mailingService.send(item.getId(), item.getVersion()); Set<Long> seen = new HashSet<>();
        for (int i = 0; i < 300; i++) { NewsletterWorker.Envelope envelope = worker.claim(); assertNotNull(envelope); assertTrue(seen.add(envelope.id())); queue.finish(envelope.id(), NewsletterQueue.Outcome.ACCEPTED, null); }
        assertNull(worker.claim()); assertEquals(300, attempts.count());
        assertEquals(300, deliveries.findByMailingIdOrderByIdAsc(mailing.getId()).stream().filter(d -> "ACCEPTED".equals(d.getStatus())).count());
    }
    @Test void disabledSmtpRejectsSubscriptionButAllowsNewsDrafts() throws Exception {
        settings.setEnabled(false);
        mvc.perform(post("/api/newsletter/subscribe").contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"disabled@example.com\",\"language\":\"en\",\"consent\":true}"))
            .andExpect(status().isServiceUnavailable());
        assertTrue(subscribers.findAll().isEmpty()); assertNotNull(draft());
    }
    @Test void retentionDrainsMultipleBatchesAndCountsEachResultOnce() {
        Instant expired = Instant.now().minus(Duration.ofDays(91));
        Mailing mailing = new Mailing();
        mailing.setNewsId(42L);
        mailing.setTitleEn("test");
        mailing.setTitleDe("test");
        Long id = mailings.save(mailing).getId();
        for (int i = 0; i < 104; i++) {
            Subscriber subscriber = new Subscriber();
            subscriber.setEmail("batch" + i + "@example.com");
            subscriber.setUpdatedAt(expired);
            Delivery delivery = new Delivery();
            delivery.setKind("NEWS");
            delivery.setSubscriberId(subscribers.save(subscriber).getId());
            delivery.setMailingId(id);
            delivery.setStatus(List.of("ACCEPTED", "FAILED", "SKIPPED", "UNKNOWN").get(i % 4));
            delivery.setFinishedAt(expired);
            deliveries.save(delivery);
        }
        var expiredSession = new AdminSession();
        expiredSession.setTokenHash(Tokens.hash("expired"));
        expiredSession.setExpiresAt(expired);
        expiredSession.setUsername("expired");
        sessions.save(expiredSession);
        retention.cleanup();
        retention.cleanup();
        Mailing result = mailings.findById(id).orElseThrow();
        assertEquals(26, result.getAcceptedCount());
        assertEquals(26, result.getFailedCount());
        assertEquals(26, result.getSkippedCount());
        assertEquals(26, result.getUnknownCount());
        assertEquals(0, deliveries.count());
        assertEquals(0, subscribers.count());
        assertEquals(0, sessions.count());
    }

    @Test void retentionRemovesExpiredPersonalDataAndPreservesMailingCounts() {
        Subscriber pending = new Subscriber(); pending.setEmail("expired-pending@example.com"); pending.setUpdatedAt(Instant.now().minusSeconds(8 * 86400)); subscribers.save(pending);
        Subscriber removed = new Subscriber(); removed.setEmail("removed@example.com"); removed.setStatus("UNSUBSCRIBED"); removed.setUpdatedAt(Instant.now().minusSeconds(31 * 86400)); subscribers.save(removed);
        active("retain-active@example.com", "en"); clearNotificationJobs();
        NewsDto item = draft(); Mailing mailing = mailingService.send(item.getId(), item.getVersion());
        NewsletterWorker.Envelope envelope = worker.claim(); queue.finish(envelope.id(), NewsletterQueue.Outcome.ACCEPTED, null);
        Delivery delivery = deliveries.findById(envelope.id()).orElseThrow(); delivery.setFinishedAt(Instant.now().minusSeconds(91 * 86400)); deliveries.save(delivery);
        retention.cleanup();
        assertTrue(subscribers.findByEmail(pending.getEmail()).isEmpty()); assertTrue(subscribers.findByEmail(removed.getEmail()).isEmpty());
        assertTrue(subscribers.findByEmail("retain-active@example.com").isPresent()); assertFalse(deliveries.existsById(envelope.id()));
        assertEquals(1, mailings.findById(mailing.getId()).orElseThrow().getAcceptedCount());
        retention.cleanup(); assertEquals(1, mailings.findById(mailing.getId()).orElseThrow().getAcceptedCount());
    }
    @Test void actualSmtpTransportDeliversMimeToLocalServerOnly() throws Exception {
        try (var server = new java.net.ServerSocket(0, 1, java.net.InetAddress.getLoopbackAddress())) {
            server.setSoTimeout(10000);
            var received = new java.util.concurrent.CompletableFuture<String>();
            Thread smtp = new Thread(() -> {
                try (var socket = server.accept()) {
                    socket.setSoTimeout(10000);
                    var input = new java.io.BufferedReader(new java.io.InputStreamReader(socket.getInputStream(), java.nio.charset.StandardCharsets.UTF_8));
                    var output = new java.io.PrintWriter(socket.getOutputStream(), true, java.nio.charset.StandardCharsets.UTF_8);
                    output.print("220 localhost test SMTP\r\n"); output.flush();
                    String line;
                    while ((line = input.readLine()) != null) {
                        if (line.startsWith("EHLO")) output.print("250-localhost\r\n250 8BITMIME\r\n");
                        else if (line.equals("DATA")) {
                            output.print("354 Send message\r\n"); output.flush(); var data = new StringBuilder();
                            while ((line = input.readLine()) != null && !line.equals(".")) data.append(line).append("\r\n");
                            received.complete(data.toString()); output.print("250 Queued\r\n");
                        } else if (line.equals("QUIT")) { output.print("221 Bye\r\n"); output.flush(); break; }
                        else output.print("250 OK\r\n");
                        output.flush();
                    }
                } catch (Exception e) { received.completeExceptionally(e); }
            }, "local-test-smtp");
            smtp.setDaemon(true); smtp.start();
            var realSender = new org.springframework.mail.javamail.JavaMailSenderImpl(); realSender.setHost(server.getInetAddress().getHostAddress()); realSender.setPort(server.getLocalPort());
            realSender.getJavaMailProperties().put("mail.smtp.connectiontimeout", "10000"); realSender.getJavaMailProperties().put("mail.smtp.timeout", "10000");
            doAnswer(invocation -> { realSender.send((MimeMessage) invocation.getArgument(0)); return null; }).when(sender).send(any(MimeMessage.class));
            active("local-delivery@example.com", "de"); clearNotificationJobs();
            NewsDto item = draft(); mailingService.send(item.getId(), item.getVersion()); tickQueuedMail();
            String raw = received.get(10, java.util.concurrent.TimeUnit.SECONDS);
            var mime = new MimeMessage(Session.getInstance(new Properties()), new java.io.ByteArrayInputStream(raw.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
            assertEquals("Deutscher Titel", mime.getSubject()); assertEquals(1, mime.getAllRecipients().length);
            var from = (jakarta.mail.internet.InternetAddress) mime.getFrom()[0];
            assertEquals("Twiiiins", from.getPersonal());
            assertEquals(settings.getFrom(), from.getAddress());
            assertEquals(settings.getReplyTo(), ((jakarta.mail.internet.InternetAddress) mime.getReplyTo()[0]).getAddress());
            var parts = (jakarta.mail.Multipart) mime.getContent(); assertEquals(2, parts.getCount());
            assertTrue(parts.getBodyPart(0).getContent().toString().contains("/newsletter/unsubscribe?token="));
            assertTrue(parts.getBodyPart(1).getContent().toString().contains("<h2>Hallo</h2>"));
            assertEquals("ACCEPTED", deliveries.findAll().get(0).getStatus()); smtp.join(1000);
        }
    }

    @Test void unsavedPreviewRequiresAdministrator() throws Exception {
        mvc.perform(post("/api/admin/newsletter/preview").contentType(MediaType.APPLICATION_JSON).content("{\"language\":\"en\"}"))
            .andExpect(status().isUnauthorized());
    }
    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void unsavedPreviewAcceptsIncompleteDraftWithoutSmtpOrDatabaseWrites() throws Exception {
        settings.setEnabled(false); settings.setOperator(""); settings.setReplyTo("");
        long before = newsRepository.count();
        String response = mvc.perform(post("/api/admin/newsletter/preview").contentType(MediaType.APPLICATION_JSON)
            .content("{\"language\":\"en\",\"title\":\"Live <show>\",\"bodyEn\":\"<p>Draft</p><script>alert(1)</script>\"}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String html = json.readTree(response).path("data").path("html").asText();
        assertTrue(html.startsWith("<!doctype html>")); assertTrue(html.contains("bgcolor=\"#FFFFFF\""));
        assertTrue(html.contains("background:#943C31")); assertFalse(html.contains("#8300ef"));
        assertTrue(html.contains("font-family:Jost,Arial,Helvetica,sans-serif"));
        assertTrue(html.contains("https://example.com/newsletter-fonts/Jost-800-Heavy.ttf"));
        assertTrue(html.contains("Live &lt;show&gt;")); assertTrue(html.contains("Example: sender information"));
        assertTrue(html.contains("Unsubscribe (preview)")); assertFalse(html.contains("<script")); assertFalse(html.contains("token="));
        assertEquals(before, newsRepository.count()); assertEquals(0, deliveries.count());
        mvc.perform(post("/api/admin/newsletter/preview").contentType(MediaType.APPLICATION_JSON).content("{\"language\":\"en\",\"ctaUrl\":\"javascript:alert(1)\"}"))
            .andExpect(status().isBadRequest());
        mvc.perform(post("/api/admin/newsletter/preview").contentType(MediaType.APPLICATION_JSON).content("{\"language\":\"fr\"}"))
            .andExpect(status().isBadRequest());
    }
    @Test void legacyMailingKeepsDarkFooterAndLocalizedLinks() {
        String html = "<!doctype html><html><body style=\"background:#050505\">Old mailing<!--NEWSLETTER_FOOTER--></body></html>";
        String completed = content.complete(html, "de", settings, "https://example.com/news", "https://example.com/unsubscribe", false);
        assertTrue(completed.contains("background:#050505"));
        assertTrue(completed.contains("border-top:1px solid #444"));
        assertTrue(completed.contains("color:#80ffcf;text-decoration:underline"));
        assertTrue(completed.contains("href=\"https://example.com/news\">Im Browser ansehen</a>"));
        assertTrue(completed.contains("href=\"https://example.com/unsubscribe\">Abmelden</a>"));
        assertFalse(completed.contains("<!--NEWSLETTER_FOOTER-->"));
    }
    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void singleLanguageNewslettersSavePublishPreviewAndQueueBothSubscriberLanguages() throws Exception {
        active("english-reader@example.com", "en"); active("german-reader@example.com", "de"); clearNotificationJobs();
        for (String language : List.of("en", "de")) {
            boolean de = "de".equals(language);
            String title = de ? "Deutsche Ankündigung" : "English announcement";
            String body = de ? "Nur deutscher Text" : "English content only";
            var request = new java.util.HashMap<String, Object>();
            request.put("date", "2026-10-30"); request.put("title", de ? "" : title); request.put("titleDe", de ? title : "");
            request.put("bodyEn", de ? "<p></p>" : "<p>" + body + "</p>"); request.put("bodyDe", de ? "<p>" + body + "</p>" : "");
            String response = mvc.perform(post("/api/admin/news").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(request)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            long id = json.readTree(response).path("data").path("id").asLong();
            mvc.perform(put("/api/admin/news/" + id).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(request)))
                .andExpect(status().isOk());
            mvc.perform(post("/api/admin/news/" + id + "/publish")).andExpect(status().isOk());
            for (String view : List.of("en", "de")) {
                mvc.perform(get("/api/media/news/" + id).param("lang", view)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.title").value(title)).andExpect(jsonPath("$.data.body").value("<p>" + body + "</p>"));
                Map<String, Object> preview = mailingService.preview(id, view);
                assertEquals(title, preview.get("title")); assertTrue(preview.get("html").toString().contains(body));
            }
            NewsDto saved = news.adminGet(id);
            Mailing mailing = mailingService.send(id, saved.getVersion());
            assertEquals(title, mailing.getTitleEn()); assertEquals(title, mailing.getTitleDe());
            assertTrue(mailing.getHtmlEn().contains(body)); assertTrue(mailing.getHtmlDe().contains(body));
            assertEquals(2, mailing.getTotalCount());
        }
        verifyNoInteractions(sender);
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void partialLanguagesCannotPublishAndManualNewsStillRequiresItsTitle() throws Exception {
        String data = "{\"date\":\"2026-10-30\",\"title\":\"English title\",\"bodyEn\":\"<p>&nbsp;</p>\",\"titleDe\":\"\",\"bodyDe\":\"<p>German body without title</p>\"}";
        String response = mvc.perform(post("/api/admin/news").contentType(MediaType.APPLICATION_JSON).content(data))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long id = json.readTree(response).path("data").path("id").asLong();
        mvc.perform(post("/api/admin/news/" + id + "/publish")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/media/news").contentType(MediaType.APPLICATION_JSON)
            .content("{\"date\":\"2026-10-30\",\"title\":\"\",\"titleDe\":\"Nur Deutsch\"}"))
            .andExpect(status().isBadRequest());
    }

    @Test void newsletterDesignFieldsPersistAndFallBackToTheAvailableLanguage() {
        NewsCreateRequest request = new NewsCreateRequest(); request.setDate(LocalDate.now()); request.setTitle("Show"); request.setTitleDe("Konzert");
        request.setBodyEn("<p>English body</p>"); request.setBodyDe("<p>Deutscher Text</p>");
        request.setEventWhenEn("Saturday 7pm"); request.setEventLocationEn("Hall"); request.setCtaLabelEn("Tickets"); request.setCtaUrl("https://example.com/tickets");
        request.setImageUrls(List.of("/uploads/hero.jpg", "/uploads/detail.jpg"));
        NewsDto item = news.createNews(request);
        assertEquals("Saturday 7pm", item.getEventWhenEn()); assertEquals("https://example.com/tickets", item.getCtaUrl());
        Long draftId = item.getId();
        news.publish(draftId);
        String fallback = (String) mailingService.preview(draftId, "de").get("html");
        assertTrue(fallback.contains("Saturday 7pm")); assertTrue(fallback.contains(">Tickets</a>"));
        NewsUpdateRequest update = new NewsUpdateRequest(); update.setEventWhenDe("Samstag 19 Uhr"); update.setEventLocationDe("Saal"); update.setCtaLabelDe("Karten");
        item = news.updateNews(item.getId(), update); news.publish(item.getId());
        String html = (String) mailingService.preview(item.getId(), "de").get("html");
        assertTrue(html.contains("Samstag 19 Uhr")); assertTrue(html.contains("Saal")); assertTrue(html.contains(">Karten</a>"));
        assertTrue(html.indexOf("hero.jpg") < html.indexOf("Samstag 19 Uhr"));
        assertTrue(html.indexOf("Deutscher Text") < html.indexOf("detail.jpg"));
        update = new NewsUpdateRequest(); update.setEventWhenEn(""); update.setEventWhenDe("");
        NewsDto cleared = news.updateNews(item.getId(), update); assertEquals("", cleared.getEventWhenEn()); assertEquals("", cleared.getEventWhenDe());
    }
    @Test void newAndLegacyQueuedSnapshotsKeepTheirBodyAndReceiveRealFooter() {
        active("snapshot@example.com", "en"); clearNotificationJobs();
        NewsDto item = draft(); Mailing mailing = mailingService.send(item.getId(), item.getVersion());
        String snapshot = mailing.getHtmlEn();
        NewsUpdateRequest update = new NewsUpdateRequest(); update.setBodyEn("<p>Changed after queueing</p>"); news.updateNews(item.getId(), update);
        assertEquals(snapshot, mailings.findById(mailing.getId()).orElseThrow().getHtmlEn());
        NewsletterWorker.Envelope envelope = worker.claim(); assertNotNull(envelope);
        assertTrue(envelope.html().contains("Hello")); assertFalse(envelope.html().contains("Changed after queueing"));
        assertTrue(envelope.html().contains("/newsletter/unsubscribe?token="));
        assertTrue(envelope.html().contains("border-top:1px solid #E0E0E0"));
        assertTrue(envelope.html().contains("color:#1E1D1D;text-decoration:underline"));
        assertFalse(envelope.html().contains("<!--NEWSLETTER_LIGHT_FOOTER-->"));
        queue.finish(envelope.id(), NewsletterQueue.Outcome.ACCEPTED, null);
        NewsDto legacy = draft(); Mailing old = mailingService.send(legacy.getId(), legacy.getVersion());
        old.setHtmlEn("<h1>Legacy queued body</h1>"); mailings.save(old);
        envelope = worker.claim(); assertNotNull(envelope); assertTrue(envelope.html().contains("<h1>Legacy queued body</h1>"));
        assertTrue(envelope.html().contains("/newsletter/unsubscribe?token="));
    }

    @Test @org.springframework.security.test.context.support.WithMockUser(roles = "ADMIN")
    void pdfNewsletterUploadsPublishesPreviewsAndAttachesPdfToMimeEmail() throws Exception {
        byte[] pdfBytes;
        try (var doc = new org.apache.pdfbox.pdmodel.PDDocument(); var out = new java.io.ByteArrayOutputStream()) {
            doc.addPage(new org.apache.pdfbox.pdmodel.PDPage(org.apache.pdfbox.pdmodel.common.PDRectangle.A4));
            doc.save(out);
            pdfBytes = out.toByteArray();
        }
        var badFile = new org.springframework.mock.web.MockMultipartFile("file", "notes.txt", "text/plain", "hello".getBytes());
        mvc.perform(multipart("/api/admin/newsletter/pdf").file(badFile)).andExpect(status().isBadRequest());

        var pdfFile = new org.springframework.mock.web.MockMultipartFile("file", "TWIIIINS-Dec-2026.pdf", "application/pdf", pdfBytes);
        String uploadResp = mvc.perform(multipart("/api/admin/newsletter/pdf").file(pdfFile))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.filename").value("TWIIIINS-Dec-2026.pdf"))
            .andExpect(jsonPath("$.data.previewUrls[0]").exists())
            .andReturn().getResponse().getContentAsString();
        String pdfUrl = json.readTree(uploadResp).path("data").path("url").asText();
        String previewSliceUrl = json.readTree(uploadResp).path("data").path("previewUrls").get(0).asText();
        assertTrue(pdfUrl.startsWith("/uploads/file/"));
        assertTrue(previewSliceUrl.startsWith("/uploads/file/pdf-previews/"));

        var req = new java.util.HashMap<String, Object>();
        req.put("date", "2026-12-01");
        req.put("title", "December 2026 Newsletter");
        req.put("bodyEn", "");
        req.put("pdfUrlEn", pdfUrl);
        req.put("pdfFilenameEn", "TWIIIINS-Dec-2026.pdf");
        String created = mvc.perform(post("/api/admin/news").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(req)))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long id = json.readTree(created).path("data").path("id").asLong();

        mvc.perform(post("/api/admin/news/" + id + "/publish")).andExpect(status().isOk());
        mvc.perform(get("/api/media/news/" + id).param("lang", "en"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.pdfUrlEn").value(pdfUrl))
            .andExpect(jsonPath("$.data.pdfFilenameEn").value("TWIIIINS-Dec-2026.pdf"));

        Map<String, Object> previewDe = mailingService.preview(id, "de");
        assertEquals("December 2026 Newsletter", previewDe.get("title"));
        assertEquals(pdfUrl, previewDe.get("pdfUrl"));
        assertTrue(previewDe.get("html").toString().contains("Open / Download PDF"));
        assertTrue(previewDe.get("html").toString().contains(previewSliceUrl));

        active("pdf-reader@example.com", "en"); clearNotificationJobs();
        NewsDto saved = news.adminGet(id);
        mailingService.send(id, saved.getVersion());
        tickQueuedMail();

        var captor = org.mockito.ArgumentCaptor.forClass(MimeMessage.class);
        verify(sender).send(captor.capture());
        MimeMessage message = captor.getValue();
        message.saveChanges();
        assertTrue(message.getContentType().startsWith("multipart/mixed"));
        var mixed = (jakarta.mail.Multipart) message.getContent();
        assertEquals(2, mixed.getCount());
        var attachmentPart = mixed.getBodyPart(1);
        assertEquals(jakarta.mail.Part.ATTACHMENT, attachmentPart.getDisposition());
        assertEquals("TWIIIINS-Dec-2026.pdf", attachmentPart.getFileName());
        assertArrayEquals(pdfBytes, attachmentPart.getInputStream().readAllBytes());
        assertEquals("ACCEPTED", deliveries.findAll().get(0).getStatus());
    }
}
