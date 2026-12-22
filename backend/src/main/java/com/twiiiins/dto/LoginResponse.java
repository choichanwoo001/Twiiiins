package com.twiiiins.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class LoginResponse {
    private String username;
    private String message;
    private String token;
    private Instant expiresAt;
    private String role;
    private String actorUsername;
    private boolean impersonating;

    public LoginResponse(String username, String message, String token, Instant expiresAt) {
        this(username, message, token, expiresAt, "ADMIN", username, false);
    }
}
