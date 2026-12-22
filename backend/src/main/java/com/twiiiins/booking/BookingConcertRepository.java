package com.twiiiins.booking;

import org.springframework.data.jpa.repository.JpaRepository;

import org.springframework.data.jpa.repository.Query;

import java.time.LocalDate;
import java.util.List;

public interface BookingConcertRepository extends JpaRepository<BookingConcert, Long> {
    @Query("select c from BookingConcert c where c.needsReview = false and c.date <= ?2 "
            + "and coalesce(c.endDate, c.date) >= ?1")
    List<BookingConcert> confirmedBetween(LocalDate start, LocalDate end);

    List<BookingConcert> findAllByOrderByDateDescIdDesc();
}
