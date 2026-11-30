package com.twiiiins.booking;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BookingVenueRepository extends JpaRepository<BookingVenue, Long> {
    List<BookingVenue> findAllByOrderByIdAsc();
}
