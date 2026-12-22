package com.twiiiins.booking.google;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.util.List;
import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class GoogleCalendarClientTest {
    private final RestClient.Builder builder = RestClient.builder();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
    private final GoogleCalendarClient google = new GoogleCalendarClient(new GoogleCalendarSettings(
            "client", "secret", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", "https://twiiiins.com"), builder.build());

    @Test
    void limitedScopePkceAndServerSideTokenExchange() {
        String url = google.authorizationUrl("state123", "verifier123");
        assertTrue(url.contains("code_challenge_method=S256") && url.contains("access_type=offline"));
        assertTrue(url.contains("calendar.app.created") && url.contains("state=state123"));
        assertFalse(url.contains("secret") || url.contains("verifier123"));
        server.expect(requestTo("https://oauth2.googleapis.com/token")).andExpect(method(HttpMethod.POST))
                .andExpect(content().string(containsString("code_verifier=verifier123")))
                .andRespond(withSuccess("""
                  {"access_token":"access","refresh_token":"refresh","scope":"openid email https://www.googleapis.com/auth/calendar.app.created"}
                """, MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://openidconnect.googleapis.com/v1/userinfo"))
                .andExpect(header("Authorization", "Bearer access"))
                .andRespond(withSuccess("{\"sub\":\"123\",\"email\":\"test@example.org\"}", MediaType.APPLICATION_JSON));
        assertEquals("refresh", google.exchange("test", "verifier123").refreshToken());
        server.verify();
    }

    @Test
    void missingCalendarRequiresMemberAction() {
        server.expect(requestTo(containsString("/removed/events"))).andRespond(withResourceNotFound());
        assertThrows(GoogleCalendarClient.CalendarMissing.class,
                () -> google.reconcile("access", "removed", List.of()));
        server.verify();
    }

    @Test
    void readsAllPagesAndOnlyMutatesManagedShows() {
        String events = GoogleCalendarClient.API + "/calendar/events";
        server.expect(requestTo(startsWith(events + "?privateExtendedProperty=twiiiins%3Dbooking")))
                .andExpect(header("Authorization", "Bearer access"))
                .andRespond(withSuccess("""
                  {"items":[{"id":"personal"},{"id":"existing","extendedProperties":{"private":{"twiiiins":"booking","concertId":"1"}}}],
                   "nextPageToken":"more"}
                """, MediaType.APPLICATION_JSON));
        server.expect(requestTo(containsString("pageToken=more")))
                .andRespond(withSuccess("""
                  {"items":[{"id":"obsolete","extendedProperties":{"private":{"twiiiins":"booking","concertId":"3"}}}]}
                """, MediaType.APPLICATION_JSON));
        server.expect(requestTo(events + "/existing")).andExpect(method(HttpMethod.PATCH))
                .andExpect(jsonPath("$.summary").value("Moved")).andRespond(withSuccess());
        server.expect(requestTo(events + "/obsolete")).andExpect(method(HttpMethod.DELETE)).andRespond(withSuccess());
        server.expect(requestTo(events)).andExpect(method(HttpMethod.POST))
                .andExpect(jsonPath("$.extendedProperties.private.concertId").value("2"))
                .andExpect(jsonPath("$.end.date").value("2028-03-01"))
                .andExpect(jsonPath("$.description").doesNotExist()).andRespond(withSuccess());
        google.reconcile("access", "calendar", List.of(
                new GoogleCalendarClient.Show(1, "Moved", "", "2028-02-27", "2028-02-28"),
                new GoogleCalendarClient.Show(2, "Leap", "Berlin", "2028-02-29", "2028-03-01")));
        server.verify();
    }
}
