package com.twiiiins.booking;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.twiiiins.entity.User;
import com.twiiiins.entity.UserRole;
import com.twiiiins.repository.ConcertRepository;
import com.twiiiins.repository.ContactRepository;
import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.AdminSessionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:bookinghq;MODE=MySQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.driver-class-name=org.h2.Driver",
    "spring.datasource.username=sa",
    "spring.datasource.password=",
    "spring.jpa.database-platform=org.hibernate.dialect.H2Dialect",
    "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
    "spring.jpa.hibernate.ddl-auto=create-drop",
    "app.newsletter.enabled=false",
    "app.translation.enabled=false"
})
@AutoConfigureMockMvc
class BookingHqIntegrationTest {

    @TempDir
    static Path tempBackupDir;

    @DynamicPropertySource
    static void backupProps(DynamicPropertyRegistry registry) {
        registry.add("app.booking.backup-dir", () -> tempBackupDir.toAbsolutePath().toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired UserRepository userRepository;
    @Autowired AdminSessionRepository sessionRepository;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired BookingDayRepository dayRepo;
    @Autowired BookingConcertRepository bookingConcertRepo;
    @Autowired BookingTourWindowRepository windowRepo;
    @Autowired BookingWishRepository wishRepo;
    @Autowired BookingFestivalLeadRepository leadRepo;
    @Autowired BookingVenueRepository venueRepo;
    @Autowired BookingContactRepository bookingContactRepo;
    @Autowired BookingAuditLogRepository auditLogRepo;
    @Autowired ConcertRepository publicConcertRepo;
    @Autowired ContactRepository publicContactRepo;

    String superToken;
    String adminToken;
    String bookingToken;

    @BeforeEach
    void setUp() throws Exception {
        auditLogRepo.deleteAll();
        dayRepo.deleteAll();
        bookingConcertRepo.deleteAll();
        windowRepo.deleteAll();
        wishRepo.deleteAll();
        leadRepo.deleteAll();
        venueRepo.deleteAll();
        bookingContactRepo.deleteAll();
        sessionRepository.deleteAll();

        ensureUser("chanwoo_test", "SuperPass123!", UserRole.SUPER_ADMIN);
        ensureUser("dowon_test", "AdminPass123!", UserRole.ADMIN);
        ensureUser("shaggy_test", "BookingPass123!", UserRole.BOOKING);

        superToken = loginAndGetToken("chanwoo_test", "SuperPass123!", true);
        adminToken = loginAndGetToken("dowon_test", "AdminPass123!", false);
        bookingToken = loginAndGetToken("shaggy_test", "BookingPass123!", false);
    }

    private void ensureUser(String username, String rawPassword, UserRole role) {
        User u = userRepository.findByUsername(username).orElseGet(User::new);
        u.setUsername(username);
        u.setPassword(passwordEncoder.encode(rawPassword));
        u.setRole(role);
        u.setActive(true);
        userRepository.save(u);
    }

    private String loginAndGetToken(String username, String password, boolean rememberMe) throws Exception {
        String res = mvc.perform(post("/api/auth/login")
                        .with(req -> { req.setRemoteAddr("10.0.0." + Math.abs(username.hashCode() % 200 + 1)); return req; })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("username", username, "password", password, "rememberMe", rememberMe))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return json.readTree(res).path("data").path("token").asText();
    }

    @Test
    void anonymousBookingRequestsReturn401AndRoleMatrixIsEnforced() throws Exception {
        // Anonymous GET to /api/booking/** MUST return 401 (protected before public GET /api/**)
        mvc.perform(get("/api/booking/overview")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/booking/days")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/booking/wishes")).andExpect(status().isUnauthorized());

        // BOOKING gets 403 on all private booking resources, audit-logs, export, restore, admin CMS, and user management
        for (String forbidden : List.of(
                "/api/booking/wishes",
                "/api/booking/leads",
                "/api/booking/venues",
                "/api/booking/contacts",
                "/api/booking/audit-logs",
                "/api/booking/export",
                "/api/auth/users",
                "/api/admin/translations"
        )) {
            mvc.perform(get(forbidden).header("Authorization", "Bearer " + bookingToken))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(post("/api/booking/restore").header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isForbidden());

        // ADMIN can access private booking resources & export, but gets 403 on restore, user management & impersonation
        mvc.perform(get("/api/booking/wishes").header("Authorization", "Bearer " + adminToken)).andExpect(status().isOk());
        mvc.perform(get("/api/booking/export").header("Authorization", "Bearer " + adminToken)).andExpect(status().isOk());
        mvc.perform(get("/api/booking/audit-logs").header("Authorization", "Bearer " + adminToken)).andExpect(status().isOk());
        mvc.perform(get("/api/auth/users").header("Authorization", "Bearer " + adminToken)).andExpect(status().isForbidden());
        mvc.perform(post("/api/auth/impersonate").header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"shaggy_test\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/booking/restore").header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void superAdminAccountManagementAndImpersonationAuditTrailWorkEndToEnd() throws Exception {
        // Create new user
        String createdBody = mvc.perform(post("/api/auth/users")
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "username", "temp_member",
                                "password", "InitialPass123!",
                                "role", "BOOKING"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.username").value("temp_member"))
                .andReturn().getResponse().getContentAsString();
        long newId = json.readTree(createdBody).path("data").path("id").asLong();

        // Login as temp_member, then SUPER_ADMIN resets password -> old token must immediately return 401
        String tempToken = loginAndGetToken("temp_member", "InitialPass123!", false);
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + tempToken)).andExpect(status().isOk());

        mvc.perform(post("/api/auth/users/" + newId + "/reset-password")
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("newPassword", "ResetPass456!"))))
                .andExpect(status().isOk());

        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + tempToken)).andExpect(status().isUnauthorized());

        // Start impersonation as shaggy_test (BOOKING)
        mvc.perform(post("/api/auth/impersonate")
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("username", "shaggy_test"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.username").value("shaggy_test"))
                .andExpect(jsonPath("$.data.role").value("BOOKING"))
                .andExpect(jsonPath("$.data.actorUsername").value("chanwoo_test"))
                .andExpect(jsonPath("$.data.impersonating").value(true));

        // While impersonating BOOKING, private endpoints are 403
        mvc.perform(get("/api/booking/wishes").header("Authorization", "Bearer " + superToken))
                .andExpect(status().isForbidden());

        // Creating a day while impersonating records actor=chanwoo_test, effective=shaggy_test
        mvc.perform(put("/api/booking/days/2028-02-29")
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "Open", "title", "Leap Day Tour"))))
                .andExpect(status().isOk());

        // Exit impersonation -> back to SUPER_ADMIN
        mvc.perform(post("/api/auth/impersonate/exit")
                        .header("Authorization", "Bearer " + superToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.username").value("chanwoo_test"))
                .andExpect(jsonPath("$.data.role").value("SUPER_ADMIN"))
                .andExpect(jsonPath("$.data.impersonating").value(false));

        // Verify audit logs contain IMPERSONATE_START, CREATE (actor=chanwoo_test, effective=shaggy_test), IMPERSONATE_END
        List<BookingAuditLog> logs = auditLogRepo.findTop100ByOrderByOccurredAtDescIdDesc();
        assertTrue(logs.stream().anyMatch(l -> "IMPERSONATE_START".equals(l.getAction()) && "chanwoo_test".equals(l.getActorUsername()) && "shaggy_test".equals(l.getEffectiveUsername())));
        assertTrue(logs.stream().anyMatch(l -> "CREATE".equals(l.getAction()) && "BOOKING_DAY".equals(l.getEntityType()) && "chanwoo_test".equals(l.getActorUsername()) && "shaggy_test".equals(l.getEffectiveUsername())));
        assertTrue(logs.stream().anyMatch(l -> "IMPERSONATE_END".equals(l.getAction()) && "chanwoo_test".equals(l.getActorUsername())));
    }

    @Test
    void sparseLeapYearCalendarConcertsWindowsPrivateViewsAndVersionConflict409Work() throws Exception {
        long publicConcertBefore = publicConcertRepo.count();
        long publicContactBefore = publicContactRepo.count();

        // Upsert leap day 2028-02-29
        String dayBody = mvc.perform(put("/api/booking/days/2028-02-29")
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "Open", "city", "Berlin"))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long v0 = json.readTree(dayBody).path("data").path("version").asLong();

        // Update with valid version succeeds
        mvc.perform(put("/api/booking/days/2028-02-29")
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "Fixed", "city", "Munich", "version", v0))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.city").value("Munich"));

        // Stale version v0 returns 409 Conflict with latest record in data
        mvc.perform(put("/api/booking/days/2028-02-29")
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "Hold", "city", "Stale", "version", v0))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("VERSION_CONFLICT"))
                .andExpect(jsonPath("$.data.city").value("Munich"));

        // Booking concert CRUD (isolated from public concerts)
        mvc.perform(post("/api/booking/concerts")
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "date", "2028-03-10",
                                "endDate", "2028-03-11",
                                "title", "Internal Booking Gig",
                                "city", "Hamburg",
                                "kind", "TWIIIINS",
                                "needsReview", true
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.needsReview").value(true));
        assertEquals(publicConcertBefore, publicConcertRepo.count());

        // Admin-only wish & private contact (isolated from public contacts)
        mvc.perform(post("/api/booking/wishes")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "name", "Custom Festival",
                                "priority", "High",
                                "category", "Custom Free Category",
                                "stage", "Custom Stage 2028"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.category").value("Custom Free Category"));

        mvc.perform(post("/api/booking/contacts")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "organization", "Private Agency",
                                "person", "Jane Doe",
                                "email", "private@example.com"
                        ))))
                .andExpect(status().isOk());
        assertEquals(publicContactBefore, publicContactRepo.count());

        // Overview: BOOKING must NOT receive privatePipeline; ADMIN MUST receive privatePipeline
        mvc.perform(get("/api/booking/overview?year=2028").header("Authorization", "Bearer " + bookingToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalConcerts").value(1))
                .andExpect(jsonPath("$.data.privatePipeline").doesNotExist());

        mvc.perform(get("/api/booking/overview?year=2028").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.privatePipeline.wishConcertsCount").value(1))
                .andExpect(jsonPath("$.data.privatePipeline.contactsCount").value(1));
    }

    @Test
    void jsonRestoreThreeLayerSafetyNetSnapshotValidationAndSparseDays() throws Exception {
        // Seed one existing day first
        mvc.perform(put("/api/booking/days/2027-01-01")
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "Open", "title", "Before Restore"))))
                .andExpect(status().isOk());

        // Invalid JSON (missing required keys) -> 400 and existing day stays intact
        mvc.perform(post("/api/booking/restore")
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"days\":[]}"))
                .andExpect(status().isBadRequest());
        assertEquals(1, dayRepo.count());

        // Skip empty placeholders and retain an unspecified day with a note.
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("days", List.of(
                Map.of("date", "2027-05-23", "status", "Fixed", "title", "Fulda U1", "notes", "Check note", "fixed", true),
                Map.of("date", "2027-05-25", "status", "Not specified", "availability", "Not specified", "notes", "Keep this note"),
                Map.of("date", "2027-05-26", "status", "Not specified", "availability", ""),
                Map.ofEntries(
                        Map.entry("date", "2027-05-24"), Map.entry("status", "Not specified"),
                        Map.entry("availability", "  NOT SPECIFIED  "), Map.entry("title", ""), Map.entry("city", ""),
                        Map.entry("contact", ""), Map.entry("notes", ""),
                        Map.entry("festival", false), Map.entry("private", false),
                        Map.entry("wedding", false), Map.entry("fixed", false), Map.entry("available", false)
                )
        ));
        payload.put("history", List.of(
                Map.of("id", "hist-015", "date", "2025-07-01", "endDate", "", "title", "Oberhofen", "city", "Oberhofen", "kind", "TWIIIINS", "notes", "", "needsReview", true)
        ));
        payload.put("wishes", List.of(Map.of("id", "w-1", "priority", "High", "name", "Linz", "window", "Jul")));
        payload.put("leads", List.of(Map.of("id", "l-1", "name", "Lead 1")));
        payload.put("venues", List.of(Map.of("id", "v-1", "year", "2025", "name", "Venue 1")));
        payload.put("contacts", List.of(Map.of("id", "c-1", "organization", "Org 1")));
        payload.put("windows", List.of(Map.of("id", "t-1", "month", "May", "dates", "20-25 May", "status", "Tour open")));

        String restoreRes = mvc.perform(post("/api/booking/restore")
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(payload)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.counts.days").value(2))
                .andExpect(jsonPath("$.data.counts.history").value(1))
                .andReturn().getResponse().getContentAsString();

        assertEquals("Keep this note", dayRepo.findById(LocalDate.of(2027, 5, 25)).orElseThrow().getNotes());
        String snapshotFile = json.readTree(restoreRes).path("data").path("snapshotFile").asText();
        assertTrue(Files.exists(tempBackupDir.resolve(snapshotFile)), "Pre-restore snapshot must exist");
        assertTrue(auditLogRepo.findTop100ByOrderByOccurredAtDescIdDesc().stream()
                .anyMatch(l -> "RESTORE".equals(l.getAction()) && snapshotFile.equals(l.getEntityId())));

        // Export returns all 7 restored arrays
        mvc.perform(get("/api/booking/export").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.days.length()").value(2))
                .andExpect(jsonPath("$.data.history.length()").value(1))
                .andExpect(jsonPath("$.data.wishes.length()").value(1))
                .andExpect(jsonPath("$.data.leads.length()").value(1))
                .andExpect(jsonPath("$.data.venues.length()").value(1))
                .andExpect(jsonPath("$.data.contacts.length()").value(1))
                .andExpect(jsonPath("$.data.windows.length()").value(1));
    }

    @Test
    void fullCrudUpdateDelete409AndOwnPasswordChange() throws Exception {
        // Day range query & delete
        mvc.perform(put("/api/booking/days/2028-04-01")
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "Hold", "notes", "Test"))))
                .andExpect(status().isOk());
        mvc.perform(get("/api/booking/days?from=2028-04-01&to=2028-04-30")
                        .header("Authorization", "Bearer " + bookingToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));
        mvc.perform(delete("/api/booking/days/2028-04-01").header("Authorization", "Bearer " + bookingToken))
                .andExpect(status().isOk());

        // Concert create -> update -> 409 -> delete
        JsonNode cCreated = json.readTree(mvc.perform(post("/api/booking/concerts")
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("date", "2028-05-01", "title", "C1", "city", "Seoul"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
        long cid = cCreated.path("id").asLong();
        long cv = cCreated.path("version").asLong();
        mvc.perform(put("/api/booking/concerts/" + cid)
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("date", "2028-05-01", "title", "C1 Updated", "version", cv))))
                .andExpect(status().isOk());
        mvc.perform(put("/api/booking/concerts/" + cid)
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("date", "2028-05-01", "title", "Stale", "version", cv))))
                .andExpect(status().isConflict());
        mvc.perform(delete("/api/booking/concerts/" + cid).header("Authorization", "Bearer " + bookingToken))
                .andExpect(status().isOk());

        // Window create -> list -> update -> delete
        JsonNode wCreated = json.readTree(mvc.perform(post("/api/booking/windows")
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("month", "May", "dates", "1-10 May", "status", "Tour open"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
        long wid = wCreated.path("id").asLong();
        mvc.perform(get("/api/booking/windows").header("Authorization", "Bearer " + bookingToken)).andExpect(status().isOk());
        mvc.perform(put("/api/booking/windows/" + wid)
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("month", "May", "dates", "2-10 May", "status", "Fixed", "version", wCreated.path("version").asLong()))))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/booking/windows/" + wid).header("Authorization", "Bearer " + bookingToken))
                .andExpect(status().isOk());

        // Wishes, Leads, Venues, Contacts full CRUD
        JsonNode wish = json.readTree(mvc.perform(post("/api/booking/wishes")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", "W1", "priority", "High"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
        mvc.perform(put("/api/booking/wishes/" + wish.path("id").asLong())
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", "W1 Updated", "priority", "Low", "version", wish.path("version").asLong()))))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/booking/wishes/" + wish.path("id").asLong()).header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());

        JsonNode lead = json.readTree(mvc.perform(post("/api/booking/leads")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", "L1", "stage", "Watch"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
        mvc.perform(put("/api/booking/leads/" + lead.path("id").asLong())
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", "L1 Updated", "version", lead.path("version").asLong()))))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/booking/leads/" + lead.path("id").asLong()).header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());

        JsonNode venue = json.readTree(mvc.perform(post("/api/booking/venues")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", "V1", "city", "Vienna"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
        mvc.perform(put("/api/booking/venues/" + venue.path("id").asLong())
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", "V1 Updated", "version", venue.path("version").asLong()))))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/booking/venues/" + venue.path("id").asLong()).header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());

        JsonNode contact = json.readTree(mvc.perform(post("/api/booking/contacts")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("organization", "Org1"))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
        mvc.perform(put("/api/booking/contacts/" + contact.path("id").asLong())
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("organization", "Org1 Updated", "version", contact.path("version").asLong()))))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/booking/contacts/" + contact.path("id").asLong()).header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());

        // Own password change invalidates current session
        mvc.perform(post("/api/auth/change-password")
                        .header("Authorization", "Bearer " + bookingToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("currentPassword", "BookingPass123!", "newPassword", "NewBookingPass999!"))))
                .andExpect(status().isOk());
        mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + bookingToken))
                .andExpect(status().isUnauthorized());

        // SUPER_ADMIN updates user role & active status
        Long dowonId = userRepository.findByUsername("dowon_test").orElseThrow().getId();
        mvc.perform(put("/api/auth/users/" + dowonId)
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("role", "BOOKING", "active", false))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.active").value(false));

        // Deactivated user cannot log in; impersonating inactive user is rejected
        mvc.perform(post("/api/auth/login")
                        .with(req -> { req.setRemoteAddr("10.0.1.9"); return req; })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("username", "dowon_test", "password", "AdminPass123!"))))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/auth/impersonate")
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("username", "dowon_test"))))
                .andExpect(status().isBadRequest());

        // Exercise country inference & day status buckets in overview
        for (String city : List.of("Vienna", "Zurich", "Paris", "Milano", "Amsterdam", "London", "Lyon, France")) {
            mvc.perform(post("/api/booking/concerts")
                            .header("Authorization", "Bearer " + superToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of("date", "2028-06-01", "title", "Tour " + city, "city", city))))
                    .andExpect(status().isOk());
        }
        for (Map.Entry<String, String> d : Map.of("2028-06-01", "Open", "2028-06-02", "Fixed", "2028-06-03", "Hold", "2028-06-04", "Blocked").entrySet()) {
            mvc.perform(put("/api/booking/days/" + d.getKey())
                            .header("Authorization", "Bearer " + superToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of("status", d.getValue()))))
                    .andExpect(status().isOk());
        }
        mvc.perform(get("/api/booking/overview?year=2028").header("Authorization", "Bearer " + superToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.blockedDays").value(1))
                .andExpect(jsonPath("$.data.holdDays").value(1));

        // Restore error validation branches (blank / malformed / non-object)
        mvc.perform(post("/api/booking/restore").header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON).content("   "))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/booking/restore").header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON).content("{not-json"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/booking/restore").header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON).content("[]"))
                .andExpect(status().isBadRequest());
    }
}
