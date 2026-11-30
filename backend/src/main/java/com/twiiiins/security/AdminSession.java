package com.twiiiins.security;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import java.time.Instant;

@Entity
@Table(name = "admin_sessions")
@Getter
@Setter
public class AdminSession {
    @Id
    private String tokenHash;

    @Column(nullable = false)
    private String username;

    @Column(name = "impersonated_username", length = 100)
    private String impersonatedUsername;

    @Column(nullable = false)
    private Instant expiresAt;

    public String getEffectiveUsername() {
        return (impersonatedUsername != null && !impersonatedUsername.isBlank())
                ? impersonatedUsername
                : username;
    }

    public boolean isImpersonating() {
        return impersonatedUsername != null && !impersonatedUsername.isBlank();
    }
}
