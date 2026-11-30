package com.twiiiins.booking;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BookingWishRepository extends JpaRepository<BookingWish, Long> {
    List<BookingWish> findAllByOrderByIdAsc();
}
