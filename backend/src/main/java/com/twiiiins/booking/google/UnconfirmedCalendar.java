package com.twiiiins.booking.google;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.springframework.data.jpa.repository.JpaRepository;

/** Preserve an unresolved creation even when a member switches Google accounts. */
@Entity
@Table(name = "booking_google_unconfirmed")
class UnconfirmedCalendar {
    @Id @Column(length = 64)
    String subjectHash;

    protected UnconfirmedCalendar() {}
    UnconfirmedCalendar(String subjectHash) { this.subjectHash = subjectHash; }
}

interface UnconfirmedCalendars extends JpaRepository<UnconfirmedCalendar, String> {}
