package com.twiiiins.booking.google;

import jakarta.persistence.*;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "booking_google_calendars")
class GoogleCalendarLink {
    @Id
    @Column(name = "user_id")
    Long userId;
    @Column(name = "subject_hash", length = 64, nullable = false, unique = true)
    String subjectHash;
    String email;
    @Column(name = "encrypted_token", columnDefinition = "TEXT")
    String encryptedToken;
    String calendarId;
    LocalDate firstDay;
    String snapshotHash;
    Instant syncedAt;
    String failure;
    @Version Long version;

    protected GoogleCalendarLink() {}
}
