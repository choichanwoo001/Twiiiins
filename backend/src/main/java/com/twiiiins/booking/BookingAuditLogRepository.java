package com.twiiiins.booking;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BookingAuditLogRepository extends JpaRepository<BookingAuditLog, Long> {
    Page<BookingAuditLog> findAllByOrderByOccurredAtDescIdDesc(Pageable pageable);
    List<BookingAuditLog> findTop100ByOrderByOccurredAtDescIdDesc();
}
