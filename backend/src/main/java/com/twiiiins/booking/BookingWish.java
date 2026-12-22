package com.twiiiins.booking;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "booking_wishes")
@Getter
@Setter
public class BookingWish {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "external_id", length = 80)
    private String externalId;

    @Column(nullable = false, length = 32)
    private String priority = "Medium";

    @Column(nullable = false, length = 255)
    private String name;

    @Column(length = 120)
    private String category;

    @Column(length = 160)
    private String city;

    @Column(name = "window_label", length = 120)
    private String windowLabel;

    @Column(length = 160)
    private String person;

    @Column(length = 255)
    private String email;

    @Column(length = 120)
    private String stage;

    @Column(nullable = false)
    private boolean contacted;

    @Column(nullable = false)
    private boolean booked;

    @Column(columnDefinition = "TEXT")
    private String notes;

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
