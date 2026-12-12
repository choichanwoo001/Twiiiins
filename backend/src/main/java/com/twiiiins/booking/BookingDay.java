package com.twiiiins.booking;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "booking_days")
@Getter
@Setter
public class BookingDay {

    @Id
    @Column(name = "date", nullable = false)
    private LocalDate date;

    @Column(nullable = false, length = 40)
    private String status = "Not specified";

    @Column(length = 80)
    private String availability;

    @Column(length = 255)
    private String title;

    @Column(length = 160)
    private String city;

    @Column(length = 160)
    private String contact;

    @Column(columnDefinition = "TEXT")
    private String notes;

    @Column(nullable = false)
    private boolean festival;

    @Column(name = "private_event", nullable = false)
    private boolean privateEvent;

    @Column(nullable = false)
    private boolean wedding;

    @Column(nullable = false)
    private boolean fixed;

    @Column(nullable = false)
    private boolean available;

    // Older backups and existing rows can have conflicting status and flags.
    String effectiveStatus() {
        return resolveStatus(status, fixed, available);
    }

    void applyStatus(String value, boolean fixedFlag, boolean availableFlag) {
        status = resolveStatus(value, fixedFlag, availableFlag);
        fixed = "Fixed".equals(status);
        available = isOpenStatus(status);
    }

    private static String resolveStatus(String value, boolean fixedFlag, boolean availableFlag) {
        String status = value == null || value.isBlank() ? "Not specified" : value.trim();
        if (fixedFlag || "Fixed".equalsIgnoreCase(status)) return "Fixed";
        if (availableFlag && "Not specified".equalsIgnoreCase(status)) return "Open";
        return status;
    }

    static boolean isOpenStatus(String status) {
        return "Open".equalsIgnoreCase(status) || "Tour open".equalsIgnoreCase(status)
                || "Festival target".equalsIgnoreCase(status);
    }

    @Version
    @Column(nullable = false)
    private Long version = 0L;

    @Column(name = "updated_by", length = 100)
    private String updatedBy;

    @Column(name = "updated_at")
    private Instant updatedAt;
}
