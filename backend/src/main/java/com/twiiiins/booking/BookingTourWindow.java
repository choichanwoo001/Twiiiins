package com.twiiiins.booking;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "booking_tour_windows")
@Getter
@Setter
public class BookingTourWindow {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "external_id", length = 80)
    private String externalId;

    @Column(name = "month_label", length = 60)
    private String month;

    @Column(nullable = false, length = 120)
    private String dates;

    @Column(nullable = false, length = 60)
    private String status = "Tour open";

    @Column(length = 255)
    private String occasion;

    @Column(length = 180)
    private String area;

    @Column(columnDefinition = "TEXT")
    private String action;

    @Version
    @Column(nullable = false)
    private Long version = 0L;

    @Column(name = "updated_by", length = 100)
    private String updatedBy;

    @Column(name = "updated_at")
    private Instant updatedAt;
}
