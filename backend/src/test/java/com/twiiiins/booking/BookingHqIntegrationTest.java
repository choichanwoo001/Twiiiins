package com.twiiiins.booking;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.twiiiins.dto.LoginRequest;
import com.twiiiins.entity.User;
import com.twiiiins.entity.UserRole;
import com.twiiiins.repository.ConcertRepository;
import com.twiiiins.repository.ContactRepository;
import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.AdminSessionRepository;
import com.twiiiins.service.AuthService;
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
    @Autowired AuthService authService;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired BookingDayRepository dayRepo;
    @Autowired BookingConcertRepository bookingConcertRepo;
    @Autowired BookingTourWindowRepository windowRepo;
    @Autowired BookingWishRepository wishRepo;
    @Autowired BookingFestivalLeadRepository leadRepo;
    @Autowired BookingVenueRepository venueRepo;
    @Autowired BookingContactRepository bookingContactRepo;
    @Autowired BookingAuditLogRepository auditLogRepo;
    @Autowired BookingNotificationRepository inbox;
    @Autowired ConcertRepository publicConcertRepo;
    @Autowired ContactRepository publicContactRepo;

    String superToken;
    String adminToken;
    String bookingToken;

    @Test
    void concertChangesReconcileSharedDatesAndKeepCalendarNotes() throws Exception {
        String token = "Bearer " + bookingToken;
        LocalDate first = LocalDate.of(2028, 7, 15);
        String path = "/api/booking/concerts";
        JsonNode show = json.readTree(mvc.perform(post(path).header("Authorization", token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("date", first.toString(), "endDate", "2028-07-16",
                        "title", "Festival", "calendarDay", Map.of("contact", "Organizer")))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
        BookingDay day = dayRepo.findById(first).orElseThrow();
        assertTrue(day.isFixed());
        assertEquals("Organizer", day.getContact());
        mvc.perform(post(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("date", first.toString(), "title", "Stale draft",
                        "calendarDay", Map.of("version", 999)))))
                .andExpect(status().isConflict());
        assertEquals(1, bookingConcertRepo.count());
        assertTrue(dayRepo.findById(first.plusDays(1)).orElseThrow().isFixed());
        mvc.perform(put("/api/booking/days/" + first).header("Authorization", token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("version", day.getVersion(), "status", "Open"))))
                .andExpect(status().isBadRequest());
        var second = new HashMap<String, Object>(Map.of("date", "2028-07-16", "title", "Second"));
        var warning = mvc.perform(post(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(second))).andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONCERT_OVERLAP"))
                .andExpect(jsonPath("$.data[0].title").value("Festival"))
                .andReturn().getResponse();
        var acknowledged = json.readTree(warning.getContentAsByteArray()).get("data");
        second.put("acknowledged", acknowledged);
        var oldData = acknowledged.deepCopy();
        ((com.fasterxml.jackson.databind.node.ObjectNode) oldData.get(0)).put("version", 999);
        var stale = new HashMap<>(second);
        stale.put("acknowledged", oldData);
        mvc.perform(post(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(stale))).andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.code").value("CONCERT_OVERLAP"));
        assertEquals(1, bookingConcertRepo.count());
        mvc.perform(post(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(second))).andExpect(status().isOk());
        String item = path + "/" + show.path("id").asLong();
        mvc.perform(put(item).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("date", "2028-07-17", "title", "Moved",
                        "version", show.path("version").asLong())))).andExpect(status().isOk());
        assertEquals("Check", dayRepo.findById(first).orElseThrow().getStatus());
        assertTrue(dayRepo.findById(first.plusDays(1)).orElseThrow().isFixed());
        assertTrue(dayRepo.findById(first.plusDays(2)).orElseThrow().isFixed());
        mvc.perform(delete(item).header("Authorization", token)).andExpect(status().isOk());
        assertEquals("Check", dayRepo.findById(first.plusDays(2)).orElseThrow().getStatus());
        mvc.perform(get("/api/booking/notifications").header("Authorization", "Bearer " + adminToken))
                .andExpect(jsonPath("$.data.unread").value(4))
                .andExpect(jsonPath("$.data.items[0].kind").value("DELETED"))
                .andExpect(jsonPath("$.data.items[1].kind").value("MOVED"))
                .andExpect(jsonPath("$.data.items[1].previousDate").value(first.toString()))
                .andExpect(jsonPath("$.data.items[1].previousEnd").value("2028-07-16"));
    }

    @Test
    void leapDayConcertIncludesBothEndsAcrossMonths() throws Exception {
        String auth = "Bearer " + bookingToken;
        String path = "/api/booking/concerts";
        mvc.perform(post(path).header("Authorization", auth).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("date", "2028-02-29", "endDate", "2028-03-01", "title", "Tour"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.period").doesNotExist());
        for (String date : List.of("2028-02-29", "2028-03-01")) {
            assertTrue(dayRepo.findById(LocalDate.parse(date)).orElseThrow().isFixed());
            mvc.perform(post(path).header("Authorization", auth).contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsBytes(Map.of("date", date, "title", "Encore"))))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.error.code").value("CONCERT_OVERLAP"));
        }
        assertEquals(2, dayRepo.count());
        mvc.perform(post(path).header("Authorization", auth).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("date", "2028-03-02", "title", "Next day"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.endDate").doesNotExist());
        assertEquals(3, dayRepo.count());
    }

    private JsonNode preview(Map<String, Object> range) throws Exception {
        return json.readTree(mvc.perform(post("/api/booking/days/range/preview")
                .header("Authorization", "Bearer " + bookingToken).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(range))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray()).get("data");
    }

    @Test
    void rangePreservesNotesAndProtectedDaysAndRetriesAtomically() throws Exception {
        String token = "Bearer " + bookingToken;
        String path = "/api/booking/days/range";
        var range = new HashMap<String, Object>(Map.of("from", "2028-02-28", "to", "2028-03-02", "status", "Open"));
        BookingDay noted = new BookingDay();
        noted.setDate(LocalDate.parse("2028-02-28"));
        noted.setNotes("Keep me");
        dayRepo.save(noted);
        BookingDay hold = new BookingDay();
        hold.setDate(LocalDate.parse("2028-03-01"));
        hold.setStatus("Hold");
        dayRepo.save(hold);
        var initial = preview(range);
        assertEquals(4, initial.size());
        assertEquals(2, dayRepo.count());
        range.put("preview", initial);
        mvc.perform(post("/api/booking/concerts").header("Authorization", "Bearer " + adminToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("title", "Leap day", "date", "2028-02-29", "notes", "private"))))
                .andExpect(status().isOk());
        mvc.perform(post(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(range))).andExpect(status().isConflict())
                .andExpect(jsonPath("$.data[1].status").value("Fixed"));
        assertFalse(dayRepo.findById(noted.getDate()).orElseThrow().isAvailable());
        range.put("preview", preview(range));
        mvc.perform(post(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(range))).andExpect(status().isOk()).andExpect(jsonPath("$.data").value(2));
        assertEquals("Keep me", dayRepo.findById(noted.getDate()).orElseThrow().getNotes());
        assertEquals("Hold", dayRepo.findById(hold.getDate()).orElseThrow().getStatus());
        assertTrue(dayRepo.findById(LocalDate.parse("2028-02-29")).orElseThrow().isFixed());
        range.put("preview", preview(range));
        mvc.perform(post(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(range))).andExpect(status().isOk()).andExpect(jsonPath("$.data").value(0));
        range.put("status", "Fixed");
        mvc.perform(post(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(range))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/booking/notifications").header("Authorization", "Bearer " + adminToken))
                .andExpect(jsonPath("$.data.unread").value(1))
                .andExpect(jsonPath("$.data.items[0].changedDays").value(2))
                .andExpect(jsonPath("$.data.items[0].recipientId").doesNotExist());
        mvc.perform(get("/api/booking/notifications").header("Authorization", token))
                .andExpect(jsonPath("$.data.unread").value(1))
                .andExpect(jsonPath("$.data.items[0].kind").value("CONFIRMED"))
                .andExpect(jsonPath("$.data.items[0].notes").doesNotExist());
    }

    @Test
    void notificationReadIsScopedAndDoesNotConsumeLaterChanges() throws Exception {
        String path = "/api/booking/notifications";
        String token = "Bearer " + bookingToken;
        mvc.perform(get(path)).andExpect(status().isUnauthorized());
        long first = 0;
        for (int day = 11; day <= 12; day++) {
            mvc.perform(put("/api/booking/days/2029-07-" + day)
                    .header("Authorization", "Bearer " + adminToken).contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsBytes(Map.of("status", "Blocked")))).andExpect(status().isOk());
            if (day == 11) first = json.readTree(mvc.perform(get(path).header("Authorization", token))
                    .andReturn().getResponse().getContentAsByteArray()).at("/data/items/0/id").asLong();
        }
        mvc.perform(put(path + "/" + first + "/read").header("Authorization", "Bearer " + superToken))
                .andExpect(status().isOk());
        mvc.perform(get(path).header("Authorization", token)).andExpect(jsonPath("$.data.unread").value(2));
        mvc.perform(put(path + "/" + first + "/read?all=true").header("Authorization", token))
                .andExpect(status().isOk());
        mvc.perform(get(path).header("Authorization", token)).andExpect(jsonPath("$.data.unread").value(1))
                .andExpect(jsonPath("$.data.items[1].seen").value(true));
        mvc.perform(get(path).header("Authorization", "Bearer " + superToken))
                .andExpect(jsonPath("$.data.unread").value(2));
        mvc.perform(post("/api/auth/impersonate").header("Authorization", "Bearer " + superToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(Map.of("username", "shaggy_test")))).andExpect(status().isOk());
        mvc.perform(put(path + "/" + first + "/read").header("Authorization", "Bearer " + superToken))
                .andExpect(status().isForbidden());
    }

    @Test
    void simultaneousBookingsOnAnEmptyDateRequireSecondConfirmation() throws Exception {
        var start = new java.util.concurrent.CyclicBarrier(2);
        var pool = java.util.concurrent.Executors.newFixedThreadPool(2);
        try {
            var responses = new ArrayList<java.util.concurrent.Future<Integer>>();
            for (String token : List.of(adminToken, bookingToken)) {
                responses.add(pool.submit(() -> {
                    start.await(10, java.util.concurrent.TimeUnit.SECONDS);
                    return mvc.perform(post("/api/booking/concerts").header("Authorization", "Bearer " + token)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(json.writeValueAsBytes(Map.of("title", "Matinee", "date", "2030-01-01"))))
                            .andReturn().getResponse().getStatus();
                }));
            }
            var codes = new ArrayList<Integer>();
            for (var response : responses) codes.add(response.get(15, java.util.concurrent.TimeUnit.SECONDS));
            Collections.sort(codes);
            assertEquals(List.of(200, 409), codes);
            assertEquals(1, bookingConcertRepo.count());
            assertEquals(1, dayRepo.count());
        } finally {
            pool.shutdownNow();
        }
    }

    @BeforeEach
    void setUp() throws Exception {
        inbox.deleteAll();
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

        // Fixture setup should not consume the HTTP login quota shared by this test context.
        superToken = authService.login(new LoginRequest("chanwoo_test", "SuperPass123!", true)).getToken();
        adminToken = authService.login(new LoginRequest("dowon_test", "AdminPass123!")).getToken();
        bookingToken = authService.login(new LoginRequest("shaggy_test", "BookingPass123!")).getToken();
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
    void fixedDayIsNeverCountedAsOpenAndCanBeReopened() throws Exception {
        var date = java.time.LocalDate.of(2027, 5, 23);
        BookingDay legacy = new BookingDay();
        legacy.setDate(date);
        legacy.setStatus("Fixed");
        legacy.setFixed(true);
        legacy.setAvailable(true);
        legacy.setUpdatedBy("test");
        legacy.setUpdatedAt(java.time.Instant.now());
        long version = dayRepo.saveAndFlush(legacy).getVersion();
        String token = "Bearer " + bookingToken;
        mvc.perform(get("/api/booking/overview?year=2027").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fixedDays").value(1))
                .andExpect(jsonPath("$.data.openDays").value(0))
                .andExpect(jsonPath("$.data.monthlyAvailability[4].fixed").value(1))
                .andExpect(jsonPath("$.data.monthlyAvailability[4].open").value(0));
        assertTrue(dayRepo.findById(date).orElseThrow().isAvailable());
        mvc.perform(put("/api/booking/days/" + date).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "Open", "version", version))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fixed").value(false))
                .andExpect(jsonPath("$.data.available").value(true));
        mvc.perform(put("/api/booking/days/" + date).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("status", "Fixed", "available", true,
                                "version", dayRepo.findById(date).orElseThrow().getVersion()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fixed").value(true))
                .andExpect(jsonPath("$.data.available").value(false));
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
                Map.of("date", "2027-05-25", "notes", "Superseded"),
                Map.of("date", "2027-05-27", "notes", "    ", "title", "  "),
                Map.of("date", "2027-05-23", "status", "Fixed", "title", "Fulda U1", "notes", "Check note", "fixed", true, "available", true),
                Map.of("date", "2027-05-25", "status", "Not specified", "availability", "Not specified", "notes", "Keep this note"),
                Map.of("date", "2027-05-25", "notes", "\u3000"),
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

        String previewPath = "/api/booking/restore/preview";
        byte[] body = json.writeValueAsBytes(payload);
        for (String token : List.of(bookingToken, adminToken)) {
            mvc.perform(post(previewPath).header("Authorization", "Bearer " + token)
                    .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        }
        long auditBefore = auditLogRepo.count();
        var filesBefore = tempBackupDir.toFile().list();
        mvc.perform(post(previewPath).header("Authorization", "Bearer " + superToken)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isBadRequest());
        String preview = mvc.perform(post(previewPath).header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.days").value(2))
                .andReturn().getResponse().getContentAsString();
        assertEquals(1, dayRepo.count());
        assertEquals("Before Restore", dayRepo.findById(LocalDate.of(2027, 1, 1)).orElseThrow().getTitle());
        assertEquals(0, bookingConcertRepo.count());
        assertEquals(auditBefore, auditLogRepo.count());
        assertArrayEquals(filesBefore, tempBackupDir.toFile().list());

        String restoreRes = mvc.perform(post("/api/booking/restore")
                        .header("Authorization", "Bearer " + superToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(payload)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.counts.days").value(2))
                .andExpect(jsonPath("$.data.counts.history").value(1))
                .andReturn().getResponse().getContentAsString();

        assertEquals(json.readTree(preview).path("data"), json.readTree(restoreRes).at("/data/counts"));
        assertEquals("Keep this note", dayRepo.findById(LocalDate.of(2027, 5, 25)).orElseThrow().getNotes());
        assertTrue(dayRepo.findById(java.time.LocalDate.of(2027, 5, 23)).orElseThrow().isFixed());
        assertFalse(dayRepo.findById(java.time.LocalDate.of(2027, 5, 23)).orElseThrow().isAvailable());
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
        LocalDate tourDate = LocalDate.of(2028, 6, 10);
        for (String city : List.of("Vienna", "Zurich", "Paris", "Milano", "Amsterdam", "London", "Lyon, France")) {
            mvc.perform(post("/api/booking/concerts")
                            .header("Authorization", "Bearer " + superToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of("date", tourDate.toString(), "title", "Tour " + city, "city", city))))
                    .andExpect(status().isOk());
            tourDate = tourDate.plusDays(1);
        }
        for (Map.Entry<String, String> d : Map.of("2028-06-05", "Open", "2028-06-02", "Fixed", "2028-06-03", "Hold", "2028-06-04", "Blocked").entrySet()) {
            mvc.perform(put("/api/booking/days/" + d.getKey())
                            .header("Authorization", "Bearer " + superToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsBytes(Map.of("status", d.getValue()))))
                    .andExpect(status().isOk());
        }
        mvc.perform(get("/api/booking/overview?year=2028").header("Authorization", "Bearer " + superToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.blockedDays").value(1))
                // June hold plus May 1 awaiting review after concert deletion.
                .andExpect(jsonPath("$.data.holdDays").value(2));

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
