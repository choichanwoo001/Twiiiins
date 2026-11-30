package com.twiiiins.booking;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;

public interface BookingDayRepository extends JpaRepository<BookingDay, LocalDate> {
    List<BookingDay> findByDateBetweenOrderByDateAsc(LocalDate from, LocalDate to);
    List<BookingDay> findAllByOrderByDateAsc();
}
