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
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(nullable = false) private Long newsId;
    @Column(name = "audience_language", nullable = false, length = 3)
    @org.hibernate.annotations.ColumnDefault("'all'")
    private String audienceLanguage = "all";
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
}
