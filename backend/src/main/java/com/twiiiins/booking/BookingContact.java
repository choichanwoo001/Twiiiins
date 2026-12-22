package com.twiiiins.booking;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "booking_contacts")
@Getter
@Setter
public class BookingContact {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "external_id", length = 80)
    private String externalId;

    @Column(nullable = false, length = 255)
    private String organization;

    @Column(length = 160)
    private String city;

    @Column(length = 160)
    private String person;

    @Column(length = 160)
    private String role;

    @Column(length = 255)
    private String email;

    @Column(length = 120)
    private String phone;

    @Column(columnDefinition = "TEXT")
    private String notes;

    @Column(length = 255)
    private String reference;

    @Version
    @Column(nullable = false)
    private Long version = 0L;

    @Column(name = "updated_by", length = 100)
    private String updatedBy;

    @Column(name = "updated_at")
    private Instant updatedAt;
}
