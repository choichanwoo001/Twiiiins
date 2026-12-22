package com.twiiiins.booking;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.LocalDate;
import java.util.List;

public interface BookingDayRepository extends JpaRepository<BookingDay, LocalDate> {
    // A common write lock also protects dates without rows. Held until commit (MySQL / H2 MySQL mode).
    @Modifying
    @Query(value = "insert into booking_schedule_lock (id) values (1) "
            + "on duplicate key update id = 1", nativeQuery = true)
    void lockSchedule();

    List<BookingDay> findByDateBetweenOrderByDateAsc(LocalDate from, LocalDate to);
    List<BookingDay> findAllByOrderByDateAsc();
}
