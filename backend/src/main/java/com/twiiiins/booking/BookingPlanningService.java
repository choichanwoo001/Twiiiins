package com.twiiiins.booking;

import com.twiiiins.exception.ResourceNotFoundException;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.util.List;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class BookingPlanningService {

    private final BookingConcertRepository concertRepository;
    private final BookingTourWindowRepository windowRepository;
    private final BookingAuditService auditService;
    private final Clock clock;
    private final BookingDayService days;
    private final BookingDayRepository dayRepository;
    private final BookingNotificationService notifications;

    public record Overlap(Long id, Long version, String title, String city, LocalDate date, LocalDate endDate) {}

    static class OverlapException extends RuntimeException {
        final List<Overlap> shows;
        OverlapException(List<Overlap> shows) { this.shows = shows; }
    }

    private void checkOverlap(ConcertRequest req, Long editingId) {
        if (req.isNeedsReview()) return;
        LocalDate end = req.getEndDate() == null ? req.getDate() : req.getEndDate();
        var overlaps = concertRepository.confirmedBetween(req.getDate(), end).stream()
                .filter(c -> !c.getId().equals(editingId))
                .sorted(java.util.Comparator.comparing(BookingConcert::getId))
                .map(c -> new Overlap(c.getId(), c.getVersion(), c.getTitle(), c.getCity(), c.getDate(), c.getEndDate()))
                .toList();
        if (!overlaps.isEmpty() && !overlaps.equals(req.getAcknowledged())) throw new OverlapException(overlaps);
    }

    @Data
    public static class ConcertRequest {
        private String externalId;
        @NotNull(message = "날짜는 필수입니다.")
        private LocalDate date;
        private LocalDate endDate;
        @NotBlank(message = "공연명은 필수입니다.")
        private String title;
        private String city;
        private String locationCity;
        private String country;
        private String showType;
        private String kind = "TWIIIINS";
        private String notes;
        private boolean needsReview;
        private BookingDayService.DayUpsertRequest calendarDay;
        private List<Overlap> acknowledged;
        private Long version;
    }

    @Data
    public static class WindowRequest {
        private String externalId;
        private String month;
        @NotBlank(message = "기간은 필수입니다.")
        private String dates;
        private String status = "Tour open";
        private String occasion;
        private String area;
        private String action;
        private Long version;
    }

    public List<BookingConcert> listConcerts() {
        return concertRepository.findAllByOrderByDateDescIdDesc();
    }

    @Transactional
    public BookingConcert createConcert(ConcertRequest req, Authentication auth) {
        dayRepository.lockSchedule();
        BookingConcert entity = new BookingConcert();
        applyConcert(entity, req, auth);
        checkOverlap(req, null);
        BookingConcert saved = concertRepository.saveAndFlush(entity);
        if (req.getCalendarDay() != null) {
            if (saved.isNeedsReview()) throw new IllegalArgumentException("검토 중인 공연은 확정할 수 없습니다.");
            var draft = req.getCalendarDay();
            draft.setStatus("Fixed");
            draft.setTitle(saved.getTitle());
            draft.setCity(saved.getCity());
            draft.setNotes(saved.getNotes());
            days.writeDay(saved.getDate(), draft, auth, false);
        }
        if (!saved.isNeedsReview()) {
            days.reconcile(saved.getDate(), saved.getEndDate(), auth);
            notifications.concert(auth, "CONFIRMED", saved, null, null);
        }
        auditService.record(auth, "CREATE", "BOOKING_CONCERT", String.valueOf(saved.getId()), null, saved);
        return saved;
    }

    @Transactional
    public BookingConcert updateConcert(Long id, ConcertRequest req, Authentication auth) {
        dayRepository.lockSchedule();
        BookingConcert existing = concertRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("부킹 공연을 찾을 수 없습니다: " + id));
        if (req.getVersion() == null || !req.getVersion().equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String beforeJson = serializeSafe(existing);
        LocalDate oldStart = existing.isNeedsReview() ? null : existing.getDate();
        LocalDate oldEnd = existing.getEndDate();
        boolean changedDates = !req.getDate().equals(oldStart) || !java.util.Objects.equals(req.getEndDate(), oldEnd);
        if (changedDates) checkOverlap(req, id);
        applyConcert(existing, req, auth);
        BookingConcert saved = concertRepository.saveAndFlush(existing);
        if (saved.isNeedsReview() && oldStart != null) {
            days.reconcile(oldStart, oldEnd, auth);
            notifications.concert(auth, "UNCONFIRMED", saved, oldStart, oldEnd);
        } else if (!saved.isNeedsReview() && changedDates) {
            days.reconcile(oldStart, oldEnd, auth);
            days.reconcile(saved.getDate(), saved.getEndDate(), auth);
            notifications.concert(auth, oldStart == null ? "CONFIRMED" : "MOVED", saved, oldStart, oldEnd);
        }
        auditService.record(auth, "UPDATE", "BOOKING_CONCERT", String.valueOf(saved.getId()), beforeJson, saved);
        return saved;
    }

    @Transactional
    public void deleteConcert(Long id, Long expectedVersion, Authentication auth) {
        dayRepository.lockSchedule();
        BookingConcert existing = concertRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("부킹 공연을 찾을 수 없습니다: " + id));
        if (expectedVersion != null && !expectedVersion.equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String beforeJson = serializeSafe(existing);
        concertRepository.delete(existing);
        concertRepository.flush();
        if (!existing.isNeedsReview()) {
            days.reconcile(existing.getDate(), existing.getEndDate(), auth);
            notifications.concert(auth, "DELETED", existing, null, null);
        }
        auditService.record(auth, "DELETE", "BOOKING_CONCERT", String.valueOf(id), beforeJson, null);
    }

    public List<BookingTourWindow> listWindows() {
        return windowRepository.findAllByOrderByIdAsc();
    }

    @Transactional
    public BookingTourWindow createWindow(WindowRequest req, Authentication auth) {
        BookingTourWindow entity = new BookingTourWindow();
        applyWindow(entity, req, auth);
        BookingTourWindow saved = windowRepository.saveAndFlush(entity);
        auditService.record(auth, "CREATE", "BOOKING_TOUR_WINDOW", String.valueOf(saved.getId()), null, saved);
        return saved;
    }

    @Transactional
    public BookingTourWindow updateWindow(Long id, WindowRequest req, Authentication auth) {
        BookingTourWindow existing = windowRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("투어 구간을 찾을 수 없습니다: " + id));
        if (req.getVersion() == null || !req.getVersion().equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String beforeJson = serializeSafe(existing);
        applyWindow(existing, req, auth);
        BookingTourWindow saved = windowRepository.saveAndFlush(existing);
        auditService.record(auth, "UPDATE", "BOOKING_TOUR_WINDOW", String.valueOf(saved.getId()), beforeJson, saved);
        return saved;
    }

    @Transactional
    public void deleteWindow(Long id, Long expectedVersion, Authentication auth) {
        BookingTourWindow existing = windowRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("투어 구간을 찾을 수 없습니다: " + id));
        if (expectedVersion != null && !expectedVersion.equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String beforeJson = serializeSafe(existing);
        windowRepository.delete(existing);
        windowRepository.flush();
        auditService.record(auth, "DELETE", "BOOKING_TOUR_WINDOW", String.valueOf(id), beforeJson, null);
    }

    private void applyConcert(BookingConcert entity, ConcertRequest req, Authentication auth) {
        if (req.getEndDate() != null && req.getEndDate().isBefore(req.getDate())) {
            throw new IllegalArgumentException("종료일은 시작일보다 빠를 수 없습니다.");
        }
        entity.setExternalId(trimToNull(req.getExternalId()));
        entity.setDate(req.getDate());
        entity.setEndDate(req.getEndDate());
        entity.setTitle(req.getTitle().trim());
        entity.setCity(trimToNull(req.getCity()));
        entity.setLocationCity(trimToNull(req.getLocationCity()));
        entity.setCountry(trimToNull(req.getCountry()));
        entity.setShowType(trimToNull(req.getShowType()));
        entity.setKind(req.getKind() != null && !req.getKind().isBlank() ? req.getKind().trim() : "TWIIIINS");
        entity.setNotes(trimToNull(req.getNotes()));
        entity.setNeedsReview(req.isNeedsReview());
        entity.setUpdatedBy(BookingAuditService.resolveActors(auth).effectiveUsername());
        entity.setUpdatedAt(clock.instant());
    }

    private void applyWindow(BookingTourWindow entity, WindowRequest req, Authentication auth) {
        entity.setExternalId(trimToNull(req.getExternalId()));
        entity.setMonth(trimToNull(req.getMonth()));
        entity.setDates(req.getDates().trim());
        entity.setStatus(req.getStatus() != null && !req.getStatus().isBlank() ? req.getStatus().trim() : "Tour open");
        entity.setOccasion(trimToNull(req.getOccasion()));
        entity.setArea(trimToNull(req.getArea()));
        entity.setAction(trimToNull(req.getAction()));
        entity.setUpdatedBy(BookingAuditService.resolveActors(auth).effectiveUsername());
        entity.setUpdatedAt(clock.instant());
    }

    private static String trimToNull(String value) {
        if (value == null) return null;
        String t = value.trim();
        return t.isEmpty() ? null : t;
    }

    private static String serializeSafe(Object obj) {
        if (obj instanceof BookingConcert c) {
            return String.format("{\"id\":%s,\"date\":\"%s\",\"title\":\"%s\",\"version\":%s}",
                    c.getId(), c.getDate(), escape(c.getTitle()), c.getVersion());
        }
        if (obj instanceof BookingTourWindow w) {
            return String.format("{\"id\":%s,\"dates\":\"%s\",\"status\":\"%s\",\"version\":%s}",
                    w.getId(), escape(w.getDates()), escape(w.getStatus()), w.getVersion());
        }
        return String.valueOf(obj);
    }

    private static String escape(String s) {
        return s == null ? "" : s.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
