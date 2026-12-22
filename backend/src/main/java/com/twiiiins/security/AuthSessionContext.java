package com.twiiiins.security;

import com.twiiiins.entity.UserRole;

public record AuthSessionContext(
        String tokenHash,
        String actorUsername,
        String effectiveUsername,
        UserRole role,
        boolean impersonating
) {}
