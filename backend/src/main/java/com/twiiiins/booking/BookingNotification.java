package com.twiiiins.booking;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.time.LocalDate;

@Entity
@Getter
@NoArgsConstructor
@Table(name = "booking_notifications", indexes = @Index(name = "idx_booking_inbox", columnList = "recipient_id,id"))
public class BookingNotification {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @JsonIgnore
    @Column(name = "recipient_id", nullable = false)
    private Long recipientId;
    @Column(nullable = false)
    private String author;
    @Column(nullable = false)
    private Instant occurredAt;
    @Column(nullable = false, length = 32)
    private String kind;
    private String title;
    private LocalDate previousDate;
    private LocalDate previousEnd;
    @Column(nullable = false)
    private LocalDate startDate;
    private LocalDate endDate;
    @Column(length = 40)
    private String status;
    private int changedDays;
    private boolean seen;

    BookingNotification(Long recipient, String author, Instant at, BookingNotificationService.Change change) {
        this.recipientId = recipient;
        this.author = author;
        occurredAt = at;
        kind = change.kind();
        title = change.title();
        previousDate = change.previousDate();
        previousEnd = change.previousEnd();
        startDate = change.startDate();
        endDate = change.endDate();
        status = change.status();
        changedDays = change.changedDays();
    }
}
