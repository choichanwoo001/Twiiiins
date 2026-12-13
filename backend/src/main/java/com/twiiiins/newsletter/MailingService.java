package com.twiiiins.newsletter;

import com.twiiiins.entity.News;
import com.twiiiins.exception.ResourceNotFoundException;
import com.twiiiins.repository.NewsRepository;
import com.twiiiins.security.Tokens;
import com.twiiiins.service.NewsPublication;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;
import static com.twiiiins.newsletter.Mailing.ALL;

@Service @RequiredArgsConstructor
public class MailingService {
    public record Audience(long total, long en, long de, String fingerprint) {
        private static Audience of(List<Subscriber> recipients) {
            long english = recipients.stream().filter(subscriber -> "en".equals(subscriber.getLanguage())).count();
            String membership = String.join("\n", recipients.stream()
                .map(subscriber -> subscriber.getId() + ":" + subscriber.getLanguage() + ":" + subscriber.getUnsubscribeVersion())
                .sorted().toList());
            return new Audience(recipients.size(), english, recipients.size() - english, Tokens.hash(membership));
        }

        private boolean matches(Audience current) {
            return total == current.total && en == current.en && de == current.de
                && (fingerprint == null || fingerprint.equals(current.fingerprint));
        }
    }
    private final java.time.Clock clock;
    private final NewsRepository news;
    private final NewsPublication publication;
    private final MailingRepository mailings;
    private final NewsletterMailboxes mailboxes;
    private final DeliveryRepository deliveries;
    private final NewsletterContent content;
    private final NewsletterSettings settings;
    private final MailGateRepository gates;

    @Transactional public Mailing send(Long newsId, Long version) {
        return send(newsId, version, true);
    }

    @Transactional public Mailing send(Long newsId, Long version, boolean publishToNews) {
        return send(newsId, version, publishToNews, null);
    }

    @Transactional public Mailing send(Long newsId, Long version, boolean publishToNews, Audience expectedAudience) {
        return send(newsId, version, publishToNews, ALL, expectedAudience);
    }

    @Transactional public Mailing send(Long newsId, Long version, boolean publishToNews, String audienceLanguage, Audience expectedAudience) {
        String scope = scope(audienceLanguage);
        MailGate gate = gates.lock();
        News item = news.lockById(newsId).orElseThrow(() -> new IllegalArgumentException("News not found"));
        publication.requireSource(item, News.NEWSLETTER);
        List<Mailing> previous = mailings.findAllByNewsId(newsId);
        for (Mailing mailing : previous) {
            if (!scope.equals(mailing.getAudienceLanguage())) continue;
            if (mailing.isPublishToNews() != publishToNews)
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This newsletter was already queued with a different publishing option.");
            return mailing;
        }
        requireCompatibleScope(scope, previous);
        settings.requireReady();
        if (gate.isPaused()) throw new IllegalArgumentException("SMTP is paused. Check settings and resume first.");
        if (!Objects.equals(item.getVersion(), version)) throw new ResponseStatusException(HttpStatus.CONFLICT, "News changed. Reload before sending.");
        if (!ALL.equals(scope) && !content.completeLanguage(item, scope)) {
            throw new IllegalArgumentException("선택한 언어의 제목과 본문(또는 PDF)을 함께 입력하세요.");
        }
        List<Subscriber> recipients = recipients(newsId, scope, previous);
        if (expectedAudience != null && !expectedAudience.matches(Audience.of(recipients))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "발송 대상이 변경되었습니다. 다시 확인하세요.");
        }
        if (!ALL.equals(scope) && recipients.isEmpty()) {
            throw new IllegalArgumentException("선택한 언어에 발송할 구독자가 없습니다.");
        }
        publication.prepareMailing(item, publishToNews);
        Mailing mailing = new Mailing(); mailing.setCreatedAt(clock.instant());
        mailing.setNewsId(newsId);
        mailing.setAudienceLanguage(scope);
        mailing.setPublishToNews(publishToNews);
        mailing.storeEditions(
            content.edition(item, "en", settings.getPublicUrl(), mailing.modeFor("en")),
            content.edition(item, "de", settings.getPublicUrl(), mailing.modeFor("de")));
        mailing.setImages(String.join("\n", item.getImageUrls()));
        mailing.setTotalCount(recipients.size());
        // The opposite language can be queued after individual delivery records expire.
        if (!ALL.equals(scope) && previous.isEmpty()) {
            for (Subscriber recipient : recipients) mailing.getMailboxHashes().add(mailboxHash(newsId, recipient));
        } else {
            previous.forEach(round -> round.getMailboxHashes().clear());
        }
        mailings.saveAndFlush(mailing);
        for (Subscriber subscriber : recipients) {
            Delivery delivery = new Delivery();
            delivery.setCreatedAt(clock.instant()); delivery.setNextAttempt(clock.instant());
            delivery.setKind("NEWS"); delivery.setMailingId(mailing.getId());
            delivery.setSubscriberId(subscriber.getId()); delivery.setEmail(subscriber.getEmail());
            delivery.setLanguage(subscriber.getLanguage());
            delivery.setSubscriptionVersion(subscriber.getUnsubscribeVersion());
            deliveries.save(delivery);
        }
        return mailing;
    }

    @Transactional(readOnly = true) public Audience audience() {
        return Audience.of(mailboxes.recipients());
    }

    @Transactional(readOnly = true) public Audience audience(Long newsId, String audienceLanguage) {
        String scope = scope(audienceLanguage);
        List<Mailing> previous = newsId == null ? List.of() : mailings.findAllByNewsId(newsId);
        requireCompatibleScope(scope, previous);
        if (previous.stream().anyMatch(mailing -> scope.equals(mailing.getAudienceLanguage()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이 언어의 발송은 이미 등록했습니다.");
        }
        return Audience.of(recipients(newsId, scope, previous));
    }

    private List<Subscriber> recipients(Long newsId, String scope, List<Mailing> previous) {
        List<Subscriber> active = mailboxes.recipients();
        if (ALL.equals(scope)) return active;
        Set<String> registeredMailboxes = new HashSet<>();
        previous.forEach(round -> registeredMailboxes.addAll(round.getMailboxHashes()));
        return active.stream().filter(subscriber -> scope.equals(subscriber.getLanguage()))
            .filter(subscriber -> registeredMailboxes.isEmpty() || !registeredMailboxes.contains(mailboxHash(newsId, subscriber)))
            .toList();
    }

    private static String mailboxHash(Long newsId, Subscriber subscriber) {
        return Tokens.hash(newsId + "\n" + NewsletterMailboxes.emailKey(subscriber.getEmail()));
    }

    private static String scope(String value) {
        if (value == null || ALL.equals(value)) return ALL;
        SubscriptionService.language(value);
        return value;
    }

    private static void requireCompatibleScope(String scope, List<Mailing> previous) {
        if (!previous.isEmpty() && (ALL.equals(scope) || previous.stream().anyMatch(round -> ALL.equals(round.getAudienceLanguage())))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "같은 글에는 전체 발송과 언어별 발송을 함께 등록할 수 없습니다.");
        }
    }
    @Transactional(readOnly = true) public Map<String, Object> preview(Long newsId, String language) {
        return previewEdition(newsId, language).asPreview();
    }

    private NewsletterEdition previewEdition(Long newsId, String language) {
        SubscriptionService.language(language);
        News item = news.findById(newsId).orElseThrow(() -> new ResourceNotFoundException("News not found"));
        publication.requireSource(item, News.NEWSLETTER);
        return content.preview(item, language, settings);
    }

    @Transactional public void test(Long newsId, String language, String email) {
        settings.requireReady();
        if (!settings.getTestRecipients().contains(email)) throw new IllegalArgumentException("Choose a configured test recipient.");
        MailGate gate = gates.lock();
        if (gate.isPaused()) throw new IllegalArgumentException("SMTP is paused.");
        NewsletterEdition preview = previewEdition(newsId, language);
        Delivery delivery = new Delivery();
        delivery.setCreatedAt(clock.instant()); delivery.setNextAttempt(clock.instant());
        delivery.setKind("TEST"); delivery.setEmail(email); delivery.setLanguage(language);
        delivery.setTestTitle("[TEST] " + preview.title());
        delivery.setTestHtml(preview.html());
        delivery.setTestPdfUrl(preview.pdfUrl());
        delivery.setTestPdfFilename(preview.pdfFilename());
        deliveries.save(delivery);
    }
}
