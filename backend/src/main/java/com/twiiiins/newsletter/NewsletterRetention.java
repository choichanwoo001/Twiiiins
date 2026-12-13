package com.twiiiins.newsletter;

import com.twiiiins.security.AdminSessionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.function.IntSupplier;

@Component
@RequiredArgsConstructor
class NewsletterRetention {
    private static final PageRequest BATCH = PageRequest.of(0, 50);
    private final Clock clock;
    private final SubscriberRepository subscribers;
    private final DeliveryRepository deliveries;
    private final MailingRepository mailings;
    private final NewsletterMailboxes mailboxes;
    private final MailAttemptRepository attempts;
    private final MailGateRepository gates;
    private final AdminSessionRepository sessions;
    private final TransactionTemplate transactions;

    @Scheduled(initialDelay = 60000, fixedDelay = 3600000)
    public void cleanup() {
        Instant now = clock.instant();
        Instant cutoff = now.minus(90, ChronoUnit.DAYS);
        transactions.executeWithoutResult(tx -> sessions.deleteExpired(now));
        transactions.executeWithoutResult(tx -> attempts.deleteByAttemptedAtBefore(cutoff));
        drain(() -> expireSubscribers(now));
        drain(() -> expireDeliveries(cutoff));
    }

    private void drain(IntSupplier batch) {
        // Each transaction removes its matches. Re-read page zero after releasing the gate.
        int size;
        do {
            size = transactions.execute(tx -> {
                gates.lock();
                return batch.getAsInt();
            });
        } while (size == BATCH.getPageSize());
    }

    private int expireSubscribers(Instant now) {
        var expired = subscribers.expired(now.minus(7, ChronoUnit.DAYS), now.minus(30, ChronoUnit.DAYS), now, BATCH);
        var removed = new ArrayList<Long>();
        for (Subscriber subscriber : expired) {
            boolean pending = "PENDING".equals(subscriber.getStatus());
            boolean inactive = "UNSUBSCRIBED".equals(subscriber.getStatus()) || "EXCLUDED".equals(subscriber.getStatus());
            if ((pending && subscriber.getUpdatedAt().isBefore(now.minus(7, ChronoUnit.DAYS)))
                    || (inactive && subscriber.getUpdatedAt().isBefore(now.minus(30, ChronoUnit.DAYS)))) {
                if (inactive) mailboxes.beforeRemoval(subscriber, now);
                removed.add(subscriber.getId());
                subscribers.delete(subscriber);
            } else {
                subscriber.clearConfirmation();
            }
        }
        if (!removed.isEmpty()) {
            deliveries.deleteConfirmations(removed);
            deliveries.skipWaiting(removed, now);
        }
        return expired.size();
    }

    private int expireDeliveries(Instant cutoff) {
        var expired = deliveries.expired(cutoff, BATCH);
        for (Delivery delivery : expired) {
            if (delivery.getMailingId() != null) {
                mailings.findById(delivery.getMailingId()).orElseThrow().retainResult(delivery.getStatus());
            }
            deliveries.delete(delivery);
        }
        return expired.size();
    }
}
