package com.twiiiins.booking;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BookingContactRepository extends JpaRepository<BookingContact, Long> {
    List<BookingContact> findAllByOrderByIdAsc();
}
