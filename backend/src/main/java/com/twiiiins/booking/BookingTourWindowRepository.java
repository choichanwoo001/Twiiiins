package com.twiiiins.booking;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BookingTourWindowRepository extends JpaRepository<BookingTourWindow, Long> {
    List<BookingTourWindow> findAllByOrderByIdAsc();
}
