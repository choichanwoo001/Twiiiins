package com.twiiiins.booking;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BookingFestivalLeadRepository extends JpaRepository<BookingFestivalLead, Long> {
    List<BookingFestivalLead> findAllByOrderByIdAsc();
}
