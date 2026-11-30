package com.twiiiins.entity;

public enum UserRole {
    SUPER_ADMIN,
    ADMIN,
    BOOKING;

    public boolean isAdminOrAbove() {
        return this == SUPER_ADMIN || this == ADMIN;
    }

    public boolean isSuperAdmin() {
        return this == SUPER_ADMIN;
    }
}
