package com.twiiiins.booking;

import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.util.Set;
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
    private final BookingConcertRepository concerts;
    private final BookingNotificationService notifications;

    public record RangeRequest(LocalDate from, LocalDate to, String status, List<PreviewDay> preview) {}
    public record PreviewDay(LocalDate date, String status, Long version) {}
    private static final Set<String> RANGE_STATUSES = Set.of("Open", "Tour open", "Blocked", "Hold", "Check", "Festival target");

    public List<PreviewDay> preview(RangeRequest range) {
        return buildPreview(range, new LinkedHashMap<>());
    }

    private List<PreviewDay> buildPreview(RangeRequest range, Map<LocalDate, BookingDay> days) {
        LocalDate start = range.from(), end = range.to();
        if (start == null || end == null || start.getYear() < 1000 || end.getYear() > 9999
                || end.isBefore(start) || end.toEpochDay() - start.toEpochDay() >= 366
                || range.status() == null || !RANGE_STATUSES.contains(range.status())) {
            throw new IllegalArgumentException("Invalid date range or availability");
        }
        repository.findByDateBetweenOrderByDateAsc(start, end).forEach(day -> days.put(day.getDate(), day));
        var confirmed = concerts.confirmedBetween(start, end);
        return start.datesUntil(end.plusDays(1)).map(date -> {
            BookingDay day = days.get(date);
            String status = day == null ? "Not specified" : day.effectiveStatus();
            if (covers(confirmed, date)) status = "Fixed";
            return new PreviewDay(date, status, day == null ? null : day.getVersion());
        }).toList();
    }

    @Transactional
    public int applyRange(RangeRequest range, Authentication auth) {
        repository.lockSchedule();
        Map<LocalDate, BookingDay> days = new LinkedHashMap<>();
        List<PreviewDay> current = buildPreview(range, days);
        if (!current.equals(range.preview())) throw new BookingVersionConflictException(current);
        int changed = 0;
        for (PreviewDay row : current) {
            if (!"Not specified".equals(row.status())) continue;
            BookingDay day = days.get(row.date());
            Map<String, Object> before = day == null ? null : snapshot(day);
            if (day == null) {
                day = new BookingDay();
                day.setDate(row.date());
            }
            day.applyStatus(range.status(), false, false);
            saveDay(day, before, auth);
            changed++;
        }
        if (changed > 0) notifications.availability(auth, range.from(), range.to(), range.status(), changed);
        return changed;
    }

    private static boolean covers(List<BookingConcert> concerts, LocalDate date) {
        return concerts.stream().anyMatch(c -> !date.isBefore(c.getDate())
                && !date.isAfter(c.getEndDate() == null ? c.getDate() : c.getEndDate()));
    }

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
        repository.lockSchedule();
        return writeDay(date, req, auth, true);
    }

    BookingDay writeDay(LocalDate date, DayUpsertRequest req, Authentication auth, boolean notify) {
        BookingDay existing = repository.findById(date).orElse(null);
        String previous = existing == null ? "Not specified" : existing.effectiveStatus();
        Map<String, Object> before = existing != null ? snapshot(existing) : null;

        if (existing == null ? req.getVersion() != null : !existing.getVersion().equals(req.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }

        BookingDay entity = existing != null ? existing : new BookingDay();
        entity.setDate(date);
        entity.applyStatus(req.getStatus(), req.isFixed(), req.isAvailable());
        if (!entity.isFixed()) requireUnbooked(date);
        entity.setAvailability(trimToNull(req.getAvailability()));
        entity.setTitle(trimToNull(req.getTitle()));
        entity.setCity(trimToNull(req.getCity()));
        entity.setContact(trimToNull(req.getContact()));
        entity.setNotes(trimToNull(req.getNotes()));
        entity.setFestival(req.isFestival());
        entity.setPrivateEvent(req.isPrivateEvent());
        entity.setWedding(req.isWedding());
        BookingDay result = saveDay(entity, before, auth);
        if (notify && !previous.equals(result.effectiveStatus())) {
            notifications.availability(auth, date, date, result.effectiveStatus(), 1);
        }
        return result;
    }

    private BookingDay saveDay(BookingDay entity, Map<String, Object> before, Authentication auth) {
        entity.setUpdatedBy(BookingAuditService.resolveActors(auth).effectiveUsername());
        entity.setUpdatedAt(clock.instant());

        BookingDay saved = repository.saveAndFlush(entity);
        auditService.record(auth, before == null ? "CREATE" : "UPDATE", "BOOKING_DAY", entity.getDate().toString(), before, snapshot(saved));
        return saved;
    }

    @Transactional
    public void delete(LocalDate date, Long expectedVersion, Authentication auth) {
        repository.lockSchedule();
        BookingDay existing = repository.findById(date).orElse(null);
        if (existing == null) {
            return;
        }
        if (expectedVersion != null && !expectedVersion.equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        Map<String, Object> before = snapshot(existing);
        requireUnbooked(date);
        if (!"Not specified".equals(existing.effectiveStatus())) {
            notifications.availability(auth, date, date, "Not specified", 1);
        }
        repository.delete(existing);
        repository.flush();
        auditService.record(auth, "DELETE", "BOOKING_DAY", date.toString(), before, null);
    }

    private void requireUnbooked(LocalDate date) {
        if (!concerts.confirmedBetween(date, date).isEmpty()) {
            throw new IllegalArgumentException("확정 공연을 먼저 변경하거나 삭제해 주세요.");
        }
    }

    // Recompute only the affected interval, after flushing the concert change.
    void reconcile(LocalDate start, LocalDate end, Authentication auth) {
        if (start == null) return;
        LocalDate last = end == null ? start : end;
        List<BookingConcert> confirmed = concerts.confirmedBetween(start, last);
        Map<LocalDate, BookingDay> days = new LinkedHashMap<>();
        for (BookingDay day : repository.findByDateBetweenOrderByDateAsc(start, last)) {
            days.put(day.getDate(), day);
        }
        for (LocalDate date = start; !date.isAfter(last); date = date.plusDays(1)) {
            boolean booked = covers(confirmed, date);
            BookingDay day = days.get(date);
            if (!booked && (day == null || !"Fixed".equals(day.effectiveStatus()))) continue;
            if (booked && day != null && day.isFixed() && !day.isAvailable() && "Fixed".equals(day.getStatus())) continue;

            Map<String, Object> before = day == null ? null : snapshot(day);
            if (day == null) {
                day = new BookingDay();
                day.setDate(date);
            }
            day.applyStatus(booked ? "Fixed" : "Check", false, false);
            saveDay(day, before, auth);
        }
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
