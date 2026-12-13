package com.twiiiins.booking;

import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.AuthSessionContext;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.LocalDate;
import java.util.List;

@Service
@RequiredArgsConstructor
public class BookingNotificationService {
    private final BookingNotificationRepository inbox;
    private final UserRepository users;
    private final Clock clock;

    record Change(String kind, String title, LocalDate previousDate, LocalDate previousEnd,
                  LocalDate startDate, LocalDate endDate, String status, int changedDays) {}
    public record Inbox(List<BookingNotification> items, long unread) {}

    void concert(Authentication auth, String kind, BookingConcert concert, ConcertPeriod previous) {
        publish(auth, new Change(kind, concert.getTitle(),
                previous == null ? null : previous.start(), previous == null ? null : previous.end(),
                concert.getDate(), concert.getEndDate(), null, 0));
    }

    void availability(Authentication auth, LocalDate start, LocalDate end, String status, int count) {
        publish(auth, new Change("AVAILABILITY", null, null, null, start, end, status, count));
    }

    // Only shared schedule operations call this method, never audit entries or data imports.
    private void publish(Authentication auth, Change change) {
        var actors = BookingAuditService.resolveActors(auth);
        var now = clock.instant();
        for (Long recipient : users.findOtherActiveIds(actors.effectiveUsername(), actors.actorUsername())) {
            inbox.save(new BookingNotification(recipient, actors.effectiveUsername(), now, change));
        }
    }

    private Long recipientId(Authentication auth) {
        return users.findByUsername(BookingAuditService.resolveActors(auth).effectiveUsername())
                .filter(u -> u.isActive()).orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN)).getId();
    }

    @Transactional(readOnly = true)
    public Inbox list(Authentication auth) {
        Long recipient = recipientId(auth);
        return new Inbox(inbox.findTop30ByRecipientIdOrderByIdDesc(recipient),
                inbox.countByRecipientIdAndSeenFalse(recipient));
    }

    @Transactional
    public void markRead(Authentication auth, long id, boolean all) {
        if (auth.getDetails() instanceof AuthSessionContext session && session.impersonating()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        inbox.markSeen(recipientId(auth), id, all);
    }
}
