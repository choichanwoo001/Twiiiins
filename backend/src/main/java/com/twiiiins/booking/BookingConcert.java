package com.twiiiins.booking;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "booking_concerts")
@Getter
@Setter
public class BookingConcert {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "external_id", length = 80)
    private String externalId;

    @Column(nullable = false)
    private LocalDate date;

    @Column(name = "end_date")
    private LocalDate endDate;

    @Column(nullable = false, length = 255)
    private String title;

    @Column(length = 160)
    private String city;

    @Column(name = "location_city", length = 120)
    private String locationCity;

    @Column(length = 80)
    private String country;

    @Column(name = "show_type", length = 80)
    private String showType;

    @Column(nullable = false, length = 40)
    private String kind = "TWIIIINS";

    @Column(columnDefinition = "TEXT")
    private String notes;

    @Column(name = "needs_review", nullable = false)
    private boolean needsReview;

    @Version
    @Column(nullable = false)
    private Long version = 0L;

    @Column(name = "updated_by", length = 100)
    private String updatedBy;

    @Column(name = "updated_at")
    private Instant updatedAt;

    public ConcertPeriod period() {
        return new ConcertPeriod(date, endDate);
    }
}
