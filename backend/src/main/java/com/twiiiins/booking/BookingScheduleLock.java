package com.twiiiins.booking;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "booking_schedule_lock")
class BookingScheduleLock {
    @Id
    private Integer id;
}
