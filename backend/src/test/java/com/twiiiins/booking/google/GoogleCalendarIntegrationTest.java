package com.twiiiins.booking.google;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.twiiiins.booking.BookingConcert;
import com.twiiiins.booking.BookingConcertRepository;
import com.twiiiins.entity.User;
import com.twiiiins.entity.UserRole;
import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.AdminSession;
import com.twiiiins.security.AdminSessionRepository;
import com.twiiiins.security.Tokens;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:googlecal;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver", "spring.datasource.username=sa",
        "spring.datasource.password=", "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "GOOGLE_CALENDAR_CLIENT_ID=test", "GOOGLE_CALENDAR_CLIENT_SECRET=test-secret",
        "GOOGLE_CALENDAR_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
})
@AutoConfigureMockMvc
class GoogleCalendarIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired UserRepository users;
    @Autowired AdminSessionRepository sessions;
    @Autowired BookingConcertRepository concerts;
    @Autowired GoogleCalendarService worker;
    @Autowired GoogleCalendarLinks links;
    @Autowired GoogleCalendarSettings settings;
    @Autowired ObjectMapper json;
    @MockBean GoogleCalendarClient google;

    static final String PATH = "/api/booking/google-calendar";

    private Long login(String name, UserRole role, String target) {
        User user = new User();
        user.setUsername(name);
        user.setRole(role);
        user.setPassword("test");
        user = users.save(user);
        var session = new AdminSession();
        session.setUsername(name);
        session.setTokenHash(Tokens.hash(name));
        session.setExpiresAt(Instant.now().plusSeconds(600));
        session.setImpersonatedUsername(target);
        sessions.save(session);
        return user.getId();
    }

    private String begin(String name) throws Exception {
        var response = mvc.perform(post(PATH + "/authorize").header("Authorization", "Bearer " + name))
                .andExpect(status().isOk()).andReturn().getResponse();
        String state = json.readTree(response.getContentAsByteArray()).at("/data/url").asText();
        return json.writeValueAsString(Map.of("state", state, "code", name));
    }

    private void connect(String name, String body, int expected) throws Exception {
        mvc.perform(post(PATH + "/connect").header("Authorization", "Bearer " + name)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().is(expected));
    }

    @Test
    void lostCreationResponseRequiresDirectConfirmationEvenAfterReauthorization() throws Exception {
        long id = login("uncertain", UserRole.BOOKING, null);
        login("acting-user", UserRole.SUPER_ADMIN, "uncertain");
        when(google.authorizationUrl(anyString(), anyString())).thenAnswer(inv -> inv.getArgument(0));
        when(google.exchange(eq("uncertain"), anyString())).thenReturn(new GoogleCalendarClient.Grant(
                Tokens.hash("uncertain"), "uncertain@example.org", "uncertain-refresh"));
        when(google.refresh("uncertain-refresh")).thenReturn("uncertain-access");
        when(google.createCalendar("uncertain-access")).thenThrow(new IllegalStateException("timeout")).thenReturn("ok");
        connect("uncertain", begin("uncertain"), 200);
        worker.tick();
        assertEquals("CHECK_CREATION", worker.status(id).failure());
        Long stale = worker.status(id).confirmationVersion();
        worker.disconnect(id);
        when(google.exchange(eq("uncertain"), anyString())).thenReturn(new GoogleCalendarClient.Grant(
                Tokens.hash("different-google"), "other@example.org", "other-refresh"));
        connect("uncertain", begin("uncertain"), 200);
        assertNull(worker.status(id).failure());
        worker.disconnect(id);
        when(google.exchange(eq("uncertain"), anyString())).thenReturn(new GoogleCalendarClient.Grant(
                Tokens.hash("uncertain"), "uncertain@example.org", "uncertain-refresh"));
        connect("uncertain", begin("uncertain"), 200);
        assertEquals("CHECK_CREATION", worker.status(id).failure());
        worker.disconnect(id);
        connect("uncertain", begin("uncertain"), 200);
        worker.tick();
        verify(google).createCalendar("uncertain-access");
        String path = PATH + "/confirm-creation?version=";
        Long version = worker.status(id).confirmationVersion();
        mvc.perform(post(path + stale).header("Authorization", "Bearer uncertain")).andExpect(status().isConflict());
        mvc.perform(post(path + version).header("Authorization", "Bearer acting-user")).andExpect(status().isForbidden());
        mvc.perform(post(path + version).header("Authorization", "Bearer uncertain")).andExpect(status().isOk());
        worker.tick();
        verify(google, times(2)).createCalendar("uncertain-access");
        assertEquals("ok", links.findById(id).orElseThrow().calendarId);
        worker.disconnect(id);
    }

    @Test
    void threeIndependentAccountsShareOnlyConfirmedShows() throws Exception {
        long first = login("dowon", UserRole.ADMIN, null);
        long second = login("linus", UserRole.ADMIN, null);
        login("shaggy", UserRole.BOOKING, null);
        login("acting", UserRole.SUPER_ADMIN, "shaggy");
        mvc.perform(get(PATH)).andExpect(status().isUnauthorized());
        mvc.perform(post(PATH + "/authorize").header("Authorization", "Bearer acting")).andExpect(status().isForbidden());
        mvc.perform(delete(PATH).header("Authorization", "Bearer acting")).andExpect(status().isForbidden());
        when(google.authorizationUrl(anyString(), anyString())).thenAnswer(inv -> inv.getArgument(0));
        for (String name : List.of("dowon", "linus", "shaggy")) {
            when(google.exchange(eq(name), anyString())).thenReturn(new GoogleCalendarClient.Grant(
                    Tokens.hash(name), name + "@example.org", "refresh-" + name));
            when(google.refresh("refresh-" + name)).thenReturn("access-" + name);
            when(google.createCalendar("access-" + name)).thenReturn("calendar-" + name);
            String body = begin(name);
            if (name.equals("dowon")) connect("shaggy", body, 400);
            connect(name, body, 200);
            connect(name, body, 400);
            mvc.perform(get(PATH).header("Authorization", "Bearer " + name))
                    .andExpect(jsonPath("$.data.email").value(name + "@example.org"))
                    .andExpect(jsonPath("$.data.encryptedToken").doesNotExist());
        }
        GoogleCalendarLink row = links.findById(first).orElseThrow();
        assertFalse(row.encryptedToken.contains("refresh-dowon"));
        row.userId = second;
        assertThrows(IllegalStateException.class, () -> settings.decrypt(row));
        LocalDate date = row.firstDay.plusDays(25);
        var gig = new BookingConcert();
        gig.setTitle("Festival");
        gig.setCity("Berlin");
        gig.setNotes("Internal only");
        gig.setDate(date);
        gig.setEndDate(date.plusDays(1));
        gig = concerts.save(gig);
        var review = new BookingConcert();
        review.setTitle("Not ready");
        review.setNeedsReview(true);
        review.setDate(date);
        concerts.save(review);
        var past = new BookingConcert();
        past.setTitle("Archive");
        past.setDate(date.minusYears(1));
        concerts.save(past);

        var ongoing = new BookingConcert();
        ongoing.setTitle("Tour");
        ongoing.setDate(row.firstDay.minusDays(2));
        ongoing.setEndDate(row.firstDay);
        ongoing = concerts.save(ongoing);
        var firstDayShow = new GoogleCalendarClient.Show(ongoing.getId(), "Tour", "",
                row.firstDay.minusDays(2).toString(), row.firstDay.plusDays(1).toString());

        worker.tick();
        worker.tick();
        var expected = new GoogleCalendarClient.Show(gig.getId(), "Festival", "Berlin",
                date.toString(), date.plusDays(2).toString());
        for (String name : List.of("dowon", "linus", "shaggy")) {
            verify(google).reconcile("access-" + name, "calendar-" + name, List.of(expected, firstDayShow));
        }
        concerts.delete(ongoing);
        mvc.perform(delete(PATH).header("Authorization", "Bearer shaggy")).andExpect(status().isOk());
        verify(google).revoke("refresh-shaggy");
        var inactive = users.findById(second).orElseThrow();
        inactive.setActive(false);
        users.save(inactive);
        gig.setTitle("Updated");
        concerts.save(gig);
        worker.tick();
        verify(google).reconcile(eq("access-dowon"), eq("calendar-dowon"),
                argThat(s -> s.size() == 1 && s.get(0).summary().equals("Updated")));
        concerts.deleteAll();
        worker.tick();
        verify(google).reconcile("access-dowon", "calendar-dowon", List.of());
        verify(google, times(1)).refresh("refresh-shaggy");
        verify(google, times(1)).refresh("refresh-linus");
        connect("shaggy", begin("shaggy"), 200);
        worker.tick();
        verify(google, times(1)).createCalendar("access-shaggy");
        verify(google).reconcile("access-shaggy", "calendar-shaggy", List.of());

        when(google.refresh("refresh-dowon")).thenThrow(new IllegalStateException()).thenReturn("access-dowon");
        var change = new BookingConcert();
        change.setDate(date);
        change.setTitle("Encore");
        concerts.save(change);
        worker.tick();
        assertEquals("RETRY", worker.status(first).failure());
        assertNull(worker.status(users.findByUsername("shaggy").orElseThrow().getId()).failure());
        worker.tick();
        assertNull(worker.status(first).failure());
        verify(google).reconcile("access-dowon", "calendar-dowon", List.of(new GoogleCalendarClient.Show(
                change.getId(), "Encore", "", date.toString(), date.plusDays(1).toString())));
        verify(google, times(1)).createCalendar("access-dowon");
        doThrow(new GoogleCalendarClient.CalendarMissing()).when(google)
                .reconcile("access-dowon", "calendar-dowon", List.of());
        concerts.deleteAll();
        worker.tick();
        assertEquals("RECONNECT", worker.status(first).failure());
        assertNull(links.findById(first).orElseThrow().calendarId);
        when(google.exchange(eq("linus"), anyString())).thenReturn(new GoogleCalendarClient.Grant(
                Tokens.hash("dowon"), "dowon@example.org", "other"));
        inactive.setActive(true);
        users.save(inactive);
        connect("linus", begin("linus"), 409);
        assertEquals("linus@example.org", worker.status(second).email());
    }
}
