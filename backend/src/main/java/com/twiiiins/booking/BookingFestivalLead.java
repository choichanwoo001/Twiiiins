package com.twiiiins.booking;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "booking_festival_leads")
@Getter
@Setter
public class BookingFestivalLead {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "external_id", length = 80)
    private String externalId;

    @Column(nullable = false, length = 255)
    private String name;

    @Column(length = 120)
    private String dates;

    @Column(length = 120)
    private String deadline;

    @Column(length = 120)
    private String stage;

    @Column(length = 160)
    private String city;

    @Column(columnDefinition = "TEXT")
    private String notes;

    @Column(length = 255)
    private String followup;

    @Column(length = 500)
    private String link;

    @Version
    @Column(nullable = false)
    private Long version = 0L;

    @Column(name = "updated_by", length = 100)
    private String updatedBy;

    @Column(name = "updated_at")
    private Instant updatedAt;
}
