package com.twiiiins.booking;

import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class BookingDayService {

    private final BookingDayRepository repository;
    private final BookingAuditService auditService;
    private final Clock clock;

    @Data
    public static class DayUpsertRequest {
        private String status = "Not specified";
        private String availability;
        private String title;
        private String city;
        private String contact;
        private String notes;
        private boolean festival;
        private boolean privateEvent;
        private boolean wedding;
        private boolean fixed;
        private boolean available;
        private Long version;
    }

    public List<BookingDay> list(Integer year, LocalDate from, LocalDate to) {
        if (from != null && to != null) {
            return repository.findByDateBetweenOrderByDateAsc(from, to);
        }
        if (year != null) {
            return repository.findByDateBetweenOrderByDateAsc(
                    LocalDate.of(year, 1, 1),
                    LocalDate.of(year, 12, 31)
            );
        }
        return repository.findAllByOrderByDateAsc();
    }

    @Transactional
    public BookingDay upsert(LocalDate date, DayUpsertRequest req, Authentication auth) {
        BookingDay existing = repository.findById(date).orElse(null);
        Map<String, Object> before = existing != null ? snapshot(existing) : null;

        if (existing != null) {
            if (req.getVersion() == null || !req.getVersion().equals(existing.getVersion())) {
                throw new BookingVersionConflictException(existing);
            }
        }

        BookingDay entity = existing != null ? existing : new BookingDay();
        entity.setDate(date);
        entity.setStatus(req.getStatus() != null && !req.getStatus().isBlank() ? req.getStatus().trim() : "Not specified");
        entity.setAvailability(trimToNull(req.getAvailability()));
        entity.setTitle(trimToNull(req.getTitle()));
        entity.setCity(trimToNull(req.getCity()));
        entity.setContact(trimToNull(req.getContact()));
        entity.setNotes(trimToNull(req.getNotes()));
        entity.setFestival(req.isFestival());
        entity.setPrivateEvent(req.isPrivateEvent());
        entity.setWedding(req.isWedding());
        entity.setFixed(req.isFixed());
        entity.setAvailable(req.isAvailable());
        entity.setUpdatedBy(BookingAuditService.resolveActors(auth).effectiveUsername());
        entity.setUpdatedAt(clock.instant());

        BookingDay saved = repository.saveAndFlush(entity);
        auditService.record(auth, existing == null ? "CREATE" : "UPDATE", "BOOKING_DAY", date.toString(), before, snapshot(saved));
        return saved;
    }

    @Transactional
    public void delete(LocalDate date, Long expectedVersion, Authentication auth) {
        BookingDay existing = repository.findById(date).orElse(null);
        if (existing == null) {
            return;
        }
        if (expectedVersion != null && !expectedVersion.equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        Map<String, Object> before = snapshot(existing);
        repository.delete(existing);
        repository.flush();
        auditService.record(auth, "DELETE", "BOOKING_DAY", date.toString(), before, null);
    }

    private static String trimToNull(String value) {
        if (value == null) return null;
        String t = value.trim();
        return t.isEmpty() ? null : t;
    }

    private static Map<String, Object> snapshot(BookingDay d) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("date", d.getDate().toString());
        m.put("status", d.getStatus());
        m.put("availability", d.getAvailability());
        m.put("title", d.getTitle());
        m.put("city", d.getCity());
        m.put("contact", d.getContact());
        m.put("notes", d.getNotes());
        m.put("festival", d.isFestival());
        m.put("privateEvent", d.isPrivateEvent());
        m.put("wedding", d.isWedding());
        m.put("fixed", d.isFixed());
        m.put("available", d.isAvailable());
        m.put("version", d.getVersion());
        return m;
    }
}
