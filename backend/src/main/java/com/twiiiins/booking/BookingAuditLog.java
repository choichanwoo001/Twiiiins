package com.twiiiins.booking;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "booking_audit_logs")
@Getter
@Setter
public class BookingAuditLog {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "occurred_at", nullable = false)
    private Instant occurredAt;

    @Column(name = "actor_username", nullable = false, length = 100)
    private String actorUsername;

    @Column(name = "effective_username", nullable = false, length = 100)
    private String effectiveUsername;

    @Column(nullable = false, length = 40)
    private String action;

    @Column(name = "entity_type", nullable = false, length = 60)
    private String entityType;

    @Column(name = "entity_id", length = 100)
    private String entityId;

    @Lob
    @Column(name = "before_json", columnDefinition = "LONGTEXT")
    private String beforeJson;

    @Lob
    @Column(name = "after_json", columnDefinition = "LONGTEXT")
    private String afterJson;
}
