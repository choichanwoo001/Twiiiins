package com.twiiiins.booking;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "booking_venues")
@Getter
@Setter
public class BookingVenue {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "external_id", length = 80)
    private String externalId;

    @Column(name = "year_label", length = 40)
    private String yearLabel;

    @Column(nullable = false, length = 255)
    private String name;

    @Column(length = 160)
    private String city;

    @Column(name = "previous_date", length = 120)
    private String previousDate;

    @Column(name = "window_label", length = 120)
    private String windowLabel;

    @Column(columnDefinition = "TEXT")
    private String outreach;

    @Column(length = 255)
    private String source;

    @Version
    @Column(nullable = false)
    private Long version = 0L;

    @Column(name = "updated_by", length = 100)
    private String updatedBy;

    @Column(name = "updated_at")
    private Instant updatedAt;
}
