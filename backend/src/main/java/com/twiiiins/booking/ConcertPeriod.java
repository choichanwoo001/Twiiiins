package com.twiiiins.booking;

import java.time.LocalDate;

/** The stored end is optional. Booking dates include both the first and last day. */
public record ConcertPeriod(LocalDate start, LocalDate end) {
    public LocalDate lastDay() {
        return end == null ? start : end;
    }

    public boolean includes(LocalDate day) {
        return !day.isBefore(start) && endsOnOrAfter(day);
    }

    public boolean endsOnOrAfter(LocalDate day) {
        return !lastDay().isBefore(day);
    }
}
