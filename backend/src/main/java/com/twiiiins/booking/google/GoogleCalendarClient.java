package com.twiiiins.booking.google;

import com.fasterxml.jackson.databind.JsonNode;
import com.twiiiins.booking.BookingConcert;
import com.twiiiins.security.Tokens;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.*;

@Component
class GoogleCalendarClient {
    static final String SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
    static final String API = "https://www.googleapis.com/calendar/v3/calendars";
    private final GoogleCalendarSettings settings;
    private final RestClient http;

    @Autowired
    GoogleCalendarClient(GoogleCalendarSettings settings) {
        this(settings, RestClient.builder().requestFactory(requestFactory()).build());
    }

    GoogleCalendarClient(GoogleCalendarSettings settings, RestClient http) {
        this.settings = settings;
        this.http = http;
    }

    private static JdkClientHttpRequestFactory requestFactory() {
        var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5)).build());
        factory.setReadTimeout(Duration.ofSeconds(12));
        return factory;
    }

    String authorizationUrl(String state, String verifier) {
        String challenge = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(HexFormat.of().parseHex(Tokens.hash(verifier)));
        return UriComponentsBuilder.fromUriString("https://accounts.google.com/o/oauth2/v2/auth")
                .queryParam("client_id", settings.clientId).queryParam("redirect_uri", settings.redirectUri)
                .queryParam("response_type", "code").queryParam("scope", "openid email " + SCOPE)
                .queryParam("access_type", "offline").queryParam("prompt", "select_account consent")
                .queryParam("state", state).queryParam("code_challenge", challenge)
                .queryParam("code_challenge_method", "S256").build().encode().toUriString();
    }

    private JsonNode token(Map<String,String> fields) {
        var form = new LinkedMultiValueMap<String,String>();
        form.add("client_id", settings.clientId);
        form.add("client_secret", settings.clientSecret);
        form.setAll(fields);
        return http.post().uri("https://oauth2.googleapis.com/token")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED).body(form).retrieve().body(JsonNode.class);
    }

    record Grant(String subjectHash, String email, String refreshToken) {}

    Grant exchange(String code, String verifier) {
        var tokens = token(Map.of("grant_type", "authorization_code", "redirect_uri", settings.redirectUri,
                "code", code, "code_verifier", verifier));
        if (!Arrays.asList(required(tokens, "scope").split(" ")).contains(SCOPE)) {
            throw new IllegalStateException("Calendar consent missing");
        }
        var profile = http.get().uri("https://openidconnect.googleapis.com/v1/userinfo")
                .headers(h -> h.setBearerAuth(required(tokens, "access_token"))).retrieve().body(JsonNode.class);
        return new Grant(Tokens.hash(required(profile, "sub")), required(profile, "email"),
                required(tokens, "refresh_token"));
    }

    String refresh(String refreshToken) {
        return required(token(Map.of("grant_type", "refresh_token", "refresh_token", refreshToken)), "access_token");
    }

    void revoke(String refreshToken) {
        var form = new LinkedMultiValueMap<String,String>();
        form.add("token", refreshToken);
        http.post().uri("https://oauth2.googleapis.com/revoke")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED).body(form).retrieve().toBodilessEntity();
    }

    String createCalendar(String access) {
        var response = http.post().uri(API).headers(h -> h.setBearerAuth(access))
                .body(Map.of("summary", "TWIIIINS", "timeZone", "Europe/Berlin"))
                .retrieve().body(JsonNode.class);
        return required(response, "id");
    }

    record Show(long id, String summary, String location, String start, String end) {
        static Show from(BookingConcert concert) {
            var period = concert.period();
            // Google uses an exclusive end for all-day events.
            return new Show(concert.getId(), concert.getTitle(), Objects.toString(concert.getCity(), ""),
                    period.start().toString(), period.lastDay().plusDays(1).toString());
        }

        Map<String,Object> event() {
            return Map.of("summary", summary, "location", location, "start", Map.of("date", start),
                    "end", Map.of("date", end), "extendedProperties", Map.of("private",
                            Map.of("twiiiins", "booking", "concertId", Long.toString(id))));
        }

        boolean matches(JsonNode event) {
            return summary.equals(event.path("summary").asText("")) && location.equals(event.path("location").asText(""))
                    && start.equals(event.at("/start/date").asText()) && end.equals(event.at("/end/date").asText());
        }
    }

    static class CalendarMissing extends RuntimeException {}

    // Fetch all pages before writing. Only events marked by this integration are managed.
    void reconcile(String access, String calendar, List<Show> shows) {
        var remaining = new LinkedHashMap<String, Show>();
        shows.forEach(s -> remaining.put(Long.toString(s.id()), s));
        var remote = new ArrayList<JsonNode>();
        String next = "";
        do {
            var page = http.get().uri(API + "/{calendar}/events?privateExtendedProperty={property}" +
                            "&maxResults=2500" + (next.isEmpty() ? "" : "&pageToken={page}"), calendar, "twiiiins=booking", next)
                    .headers(h -> h.setBearerAuth(access)).retrieve()
                    .onStatus(s -> s.value() == 404, (req, res) -> { throw new CalendarMissing(); })
                    .body(JsonNode.class);
            if (page == null || !page.path("items").isArray()) throw new IllegalStateException("Invalid event listing");
            page.path("items").forEach(remote::add);
            next = page.path("nextPageToken").asText("");
        } while (!next.isEmpty());

        for (var event : remote) {
            var tags = event.at("/extendedProperties/private");
            if (!"booking".equals(tags.path("twiiiins").asText()) || !tags.hasNonNull("concertId")) continue;
            String id = required(event, "id");
            Show show = remaining.remove(tags.path("concertId").asText());
            if (show == null) {
                http.delete().uri(API + "/{calendar}/events/{id}", calendar, id)
                        .headers(h -> h.setBearerAuth(access)).retrieve().toBodilessEntity();
            } else if (!show.matches(event)) {
                http.patch().uri(API + "/{calendar}/events/{id}", calendar, id)
                        .headers(h -> h.setBearerAuth(access)).body(show.event()).retrieve().toBodilessEntity();
            }
        }
        for (Show show : remaining.values()) {
            http.post().uri(API + "/{calendar}/events", calendar).headers(h -> h.setBearerAuth(access))
                    .body(show.event()).retrieve().toBodilessEntity();
        }
    }

    private static String required(JsonNode node, String field) {
        String value = node.path(field).asText("");
        if (value.isBlank()) throw new IllegalStateException("Missing Google response field");
        return value;
    }
}
