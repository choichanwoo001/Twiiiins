package com.twiiiins.booking.google;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.twiiiins.booking.BookingConcertRepository;
import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.AuthSessionContext;
import com.twiiiins.security.Tokens;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

import java.time.*;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Service
@Slf4j
@RequiredArgsConstructor
class GoogleCalendarService {
    private final GoogleCalendarSettings settings;
    private final GoogleCalendarClient client;
    private final GoogleCalendarLinks links;
    private final UnconfirmedCalendars unconfirmed;
    private final BookingConcertRepository concerts;
    private final UserRepository users;
    private final ObjectMapper json;
    private final Clock clock;

    private static final String CHECK_CREATION = "CHECK_CREATION";
    record Status(boolean configured, boolean connected, String email, Instant syncedAt, String failure,
                  Long confirmationVersion) {}
    private record Pending(String session, String state, String verifier, Instant expires) {}
    private final Map<Long, Pending> pending = new ConcurrentHashMap<>();
    // Single backend instance. Serialize changes for the same member without locking concert writes.
    private final Map<Long, Object> locks = new ConcurrentHashMap<>();
    private Object lock(Long id) { return locks.computeIfAbsent(id, ignored -> new Object()); }

    Status status(Long id) {
        var link = links.findById(id).orElse(null);
        boolean connected = link != null && link.encryptedToken != null;
        return new Status(settings.configured(), connected, connected ? link.email : null,
                connected ? link.syncedAt : null, connected ? link.failure : null,
                connected && CHECK_CREATION.equals(link.failure) ? link.version : null);
    }

    void confirmCreation(Long id, Long version) {
        synchronized (lock(id)) {
            var link = links.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
            if (link.encryptedToken == null || link.calendarId != null || !CHECK_CREATION.equals(link.failure)
                    || !link.version.equals(version)) throw new ResponseStatusException(HttpStatus.CONFLICT);
            unconfirmed.deleteById(link.subjectHash);
            link.failure = null;
            links.saveAndFlush(link);
        }
    }

    String start(Long id, AuthSessionContext session) {
        if (!settings.configured()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Not configured");
        var request = new Pending(session.tokenHash(), Tokens.random(), Tokens.random(), clock.instant().plusSeconds(600));
        pending.put(id, request);
        return client.authorizationUrl(request.state(), request.verifier());
    }

    void connect(Long id, AuthSessionContext session, String state, String code) {
        synchronized (lock(id)) {
            Pending request = pending.get(id);
            if (request == null || !request.session().equals(session.tokenHash()) || !request.state().equals(state)
                    || !request.expires().isAfter(clock.instant()) || !pending.remove(id, request)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Expired or invalid authorization");
            }
            GoogleCalendarClient.Grant grant;
            try {
                grant = client.exchange(code, request.verifier());
            } catch (RuntimeException ex) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Google authorization failed");
            }
            var link = links.findById(id).orElseGet(GoogleCalendarLink::new);
            if (links.existsBySubjectHashAndUserIdNot(grant.subjectHash(), id) ||
                    link.encryptedToken != null && !grant.subjectHash().equals(link.subjectHash)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Google account conflict");
            }
            if (!grant.subjectHash().equals(link.subjectHash)) {
                if (CHECK_CREATION.equals(link.failure)) {
                    unconfirmed.saveAndFlush(new UnconfirmedCalendar(link.subjectHash));
                }
                link.calendarId = null;
                link.failure = unconfirmed.existsById(grant.subjectHash()) ? CHECK_CREATION : null;
                link.firstDay = LocalDate.now(clock.withZone(ZoneId.of("Europe/Berlin")));
            }
            link.userId = id;
            link.subjectHash = grant.subjectHash();
            link.email = grant.email();
            link.encryptedToken = settings.encrypt(id, grant.refreshToken());
            if (!CHECK_CREATION.equals(link.failure)) link.failure = null;
            link.snapshotHash = null;
            link.syncedAt = null;
            links.saveAndFlush(link);
        }
    }

    boolean disconnect(Long id) {
        synchronized (lock(id)) {
            pending.remove(id);
            var link = links.findById(id).orElse(null);
            if (link == null || link.encryptedToken == null) return true;
            boolean revoked = true;
            try {
                client.revoke(settings.decrypt(link));
            } catch (RuntimeException ex) {
                revoked = false;
            }
            // Preserve the binding to reuse the same dedicated calendar after reauthorization.
            link.encryptedToken = null;
            link.email = null;
            link.snapshotHash = null;
            link.syncedAt = null;
            if (!CHECK_CREATION.equals(link.failure)) link.failure = null;
            links.saveAndFlush(link);
            return revoked;
        }
    }

    @Bean
    ThreadPoolTaskScheduler googleCalendarScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setThreadNamePrefix("google-calendar-");
        return scheduler;
    }

    @Scheduled(fixedDelay = 30000, initialDelay = 10000, scheduler = "googleCalendarScheduler")
    void tick() {
        if (!settings.configured()) return;
        pending.values().removeIf(p -> !p.expires().isAfter(clock.instant()));
        for (Long id : links.activeIds()) {
            try {
                synchronized (lock(id)) {
                    GoogleCalendarLink link = links.findById(id).orElse(null);
                    if (link != null && link.encryptedToken != null && !"RECONNECT".equals(link.failure)
                            && !CHECK_CREATION.equals(link.failure)
                            && users.findById(id).filter(u -> u.isActive()).isPresent()) sync(link);
                }
            } catch (RuntimeException ex) {
                log.warn("Calendar worker could not process a link ({})", ex.getClass().getSimpleName());
            }
        }
    }

    private void sync(GoogleCalendarLink link) {
        try {
            LocalDate firstDay = link.firstDay;
            List<GoogleCalendarClient.Show> shows = concerts.findAllByOrderByDateDescIdDesc().stream()
                    .filter(c -> !c.isNeedsReview())
                    .filter(c -> c.period().endsOnOrAfter(firstDay))
                    .map(GoogleCalendarClient.Show::from)
                    .toList();
            String hash = Tokens.hash(json.writeValueAsString(shows));
            if (hash.equals(link.snapshotHash) && link.failure == null &&
                    link.syncedAt.isAfter(clock.instant().minus(Duration.ofHours(12)))) return;
            String access = client.refresh(settings.decrypt(link));
            if (link.calendarId == null) {
                // Commit before POST. A lost response or process crash must not replay a creation.
                link.failure = CHECK_CREATION;
                link = links.saveAndFlush(link);
                try {
                    link.calendarId = client.createCalendar(access);
                } catch (RestClientResponseException rejected) {
                    if (java.util.Set.of(400, 401, 403, 429).contains(rejected.getStatusCode().value())) {
                        throw rejected;
                    }
                    return;
                } catch (RuntimeException unknown) {
                    return;
                }
                link.failure = null;
                link = links.saveAndFlush(link);
            }
            client.reconcile(access, link.calendarId, shows);
            link.snapshotHash = hash;
            link.syncedAt = clock.instant();
            link.failure = null;
        } catch (GoogleCalendarClient.CalendarMissing ex) {
            // Let the member authorize a replacement if the dedicated calendar was removed.
            link.calendarId = null;
            link.failure = "RECONNECT";
        } catch (RestClientResponseException ex) {
            int code = ex.getStatusCode().value();
            link.failure = (code == 401 || code == 400 && ex.getResponseBodyAsString().contains("invalid_grant"))
                    ? "RECONNECT" : "RETRY";
        } catch (Exception ex) {
            link.failure = "RETRY";
        }
        links.saveAndFlush(link);
    }
}
