package com.twiiiins.newsletter;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;

@Entity @Table(name = "newsletter_mailings", uniqueConstraints =
    @UniqueConstraint(name = "newsletter_mailing_scope", columnNames = {"news_id", "audience_language"})) @Getter @Setter
public class Mailing {
    static final String ALL = "all";
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(nullable = false) private Long newsId;
    @Column(name = "audience_language", nullable = false, length = 3)
    @org.hibernate.annotations.ColumnDefault("'all'")
    private String audienceLanguage = ALL;
    @JsonIgnore
    @ElementCollection
    @CollectionTable(name = "newsletter_mailing_mailboxes", joinColumns = @JoinColumn(name = "mailing_id"))
    @Column(name = "mailbox_hash", nullable = false, length = 64)
    private Set<String> mailboxHashes = new HashSet<>();
    @Column(nullable = false)
    @org.hibernate.annotations.ColumnDefault("true")
    private boolean publishToNews = true;
    private Instant createdAt = Instant.now();
    @Column(nullable = false, length = 255) private String titleEn;
    @Column(nullable = false, length = 255) private String titleDe;
    @Lob @Column(columnDefinition = "LONGTEXT") private String htmlEn;
    @Lob @Column(columnDefinition = "LONGTEXT") private String htmlDe;
    @Column(length = 2048) private String pdfUrlEn;
    @Column(length = 2048) private String pdfUrlDe;
    @Column(length = 255) private String pdfFilenameEn;
    @Column(length = 255) private String pdfFilenameDe;
    @Lob @Column(columnDefinition = "LONGTEXT") private String images;
    private boolean paused;
    private String pauseReason;
    private int acceptedCount;
    private int failedCount;
    private int skippedCount;
    private int unknownCount;
    private int totalCount;

    void retainResult(String status) {
        switch (status) {
            case "ACCEPTED" -> acceptedCount++;
            case "FAILED" -> failedCount++;
            case "UNKNOWN" -> unknownCount++;
            case "SKIPPED" -> skippedCount++;
            default -> throw new IllegalArgumentException("Unfinished delivery");
        }
    }

    enum EditionMode { WITH_FALLBACK, REQUESTED_ONLY, TITLE_ONLY }

    EditionMode modeFor(String language) {
        if (ALL.equals(audienceLanguage)) return EditionMode.WITH_FALLBACK;
        return language.equals(audienceLanguage) ? EditionMode.REQUESTED_ONLY : EditionMode.TITLE_ONLY;
    }

    void storeEditions(NewsletterEdition en, NewsletterEdition de) {
        titleEn = en.title();
        htmlEn = en.html();
        pdfUrlEn = en.pdfUrl();
        pdfFilenameEn = en.pdfFilename();
        titleDe = de.title();
        htmlDe = de.html();
        pdfUrlDe = de.pdfUrl();
        pdfFilenameDe = de.pdfFilename();
    }

    NewsletterEdition edition(String language) {
        return "de".equals(language)
            ? new NewsletterEdition(titleDe, htmlDe, pdfUrlDe, pdfFilenameDe)
            : new NewsletterEdition(titleEn, htmlEn, pdfUrlEn, pdfFilenameEn);
    }
}
