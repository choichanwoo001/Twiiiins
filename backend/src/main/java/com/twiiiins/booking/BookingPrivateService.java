package com.twiiiins.booking;

import com.twiiiins.exception.ResourceNotFoundException;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.List;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class BookingPrivateService {

    private final BookingWishRepository wishRepo;
    private final BookingFestivalLeadRepository leadRepo;
    private final BookingVenueRepository venueRepo;
    private final BookingContactRepository contactRepo;
    private final BookingAuditService auditService;
    private final Clock clock;

    @Data
    public static class WishRequest {
        private String externalId;
        private String priority = "Medium";
        @NotBlank(message = "이름은 필수입니다.")
        private String name;
        private String category;
        private String city;
        private String windowLabel;
        private String person;
        private String email;
        private String stage;
        private boolean contacted;
        private boolean booked;
        private String notes;
        private String link;
        private Long version;
    }

    @Data
    public static class LeadRequest {
        private String externalId;
        @NotBlank(message = "이름은 필수입니다.")
        private String name;
        private String dates;
        private String deadline;
        private String stage;
        private String city;
        private String notes;
        private String followup;
        private String link;
        private Long version;
    }

    @Data
    public static class VenueRequest {
        private String externalId;
        private String yearLabel;
        @NotBlank(message = "공연장명은 필수입니다.")
        private String name;
        private String city;
        private String previousDate;
        private String windowLabel;
        private String outreach;
        private String source;
        private Long version;
    }

    @Data
    public static class ContactRequest {
        private String externalId;
        @NotBlank(message = "소속/기관명은 필수입니다.")
        private String organization;
        private String city;
        private String person;
        private String role;
        private String email;
        private String phone;
        private String notes;
        private String reference;
        private Long version;
    }

    // --- Wishes ---
    public List<BookingWish> listWishes() { return wishRepo.findAllByOrderByIdAsc(); }

    @Transactional
    public BookingWish createWish(WishRequest req, Authentication auth) {
        BookingWish e = new BookingWish();
        applyWish(e, req, auth);
        BookingWish saved = wishRepo.saveAndFlush(e);
        auditService.record(auth, "CREATE", "BOOKING_WISH", String.valueOf(saved.getId()), null, saved);
        return saved;
    }

    @Transactional
    public BookingWish updateWish(Long id, WishRequest req, Authentication auth) {
        BookingWish existing = wishRepo.findById(id).orElseThrow(() -> new ResourceNotFoundException("위시 공연을 찾을 수 없습니다: " + id));
        if (req.getVersion() == null || !req.getVersion().equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String before = existing.getName() + " (v" + existing.getVersion() + ")";
        applyWish(existing, req, auth);
        BookingWish saved = wishRepo.saveAndFlush(existing);
        auditService.record(auth, "UPDATE", "BOOKING_WISH", String.valueOf(saved.getId()), before, saved);
        return saved;
    }

    @Transactional
    public void deleteWish(Long id, Long expectedVersion, Authentication auth) {
        BookingWish existing = wishRepo.findById(id).orElseThrow(() -> new ResourceNotFoundException("위시 공연을 찾을 수 없습니다: " + id));
        if (expectedVersion != null && !expectedVersion.equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String before = existing.getName();
        wishRepo.delete(existing);
        wishRepo.flush();
        auditService.record(auth, "DELETE", "BOOKING_WISH", String.valueOf(id), before, null);
    }

    // --- Festival Leads ---
    public List<BookingFestivalLead> listLeads() { return leadRepo.findAllByOrderByIdAsc(); }

    @Transactional
    public BookingFestivalLead createLead(LeadRequest req, Authentication auth) {
        BookingFestivalLead e = new BookingFestivalLead();
        applyLead(e, req, auth);
        BookingFestivalLead saved = leadRepo.saveAndFlush(e);
        auditService.record(auth, "CREATE", "BOOKING_FESTIVAL_LEAD", String.valueOf(saved.getId()), null, saved);
        return saved;
    }

    @Transactional
    public BookingFestivalLead updateLead(Long id, LeadRequest req, Authentication auth) {
        BookingFestivalLead existing = leadRepo.findById(id).orElseThrow(() -> new ResourceNotFoundException("페스티벌 리드를 찾을 수 없습니다: " + id));
        if (req.getVersion() == null || !req.getVersion().equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String before = existing.getName() + " (v" + existing.getVersion() + ")";
        applyLead(existing, req, auth);
        BookingFestivalLead saved = leadRepo.saveAndFlush(existing);
        auditService.record(auth, "UPDATE", "BOOKING_FESTIVAL_LEAD", String.valueOf(saved.getId()), before, saved);
        return saved;
    }

    @Transactional
    public void deleteLead(Long id, Long expectedVersion, Authentication auth) {
        BookingFestivalLead existing = leadRepo.findById(id).orElseThrow(() -> new ResourceNotFoundException("페스티벌 리드를 찾을 수 없습니다: " + id));
        if (expectedVersion != null && !expectedVersion.equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String before = existing.getName();
        leadRepo.delete(existing);
        leadRepo.flush();
        auditService.record(auth, "DELETE", "BOOKING_FESTIVAL_LEAD", String.valueOf(id), before, null);
    }

    // --- Venues ---
    public List<BookingVenue> listVenues() { return venueRepo.findAllByOrderByIdAsc(); }

    @Transactional
    public BookingVenue createVenue(VenueRequest req, Authentication auth) {
        BookingVenue e = new BookingVenue();
        applyVenue(e, req, auth);
        BookingVenue saved = venueRepo.saveAndFlush(e);
        auditService.record(auth, "CREATE", "BOOKING_VENUE", String.valueOf(saved.getId()), null, saved);
        return saved;
    }

    @Transactional
    public BookingVenue updateVenue(Long id, VenueRequest req, Authentication auth) {
        BookingVenue existing = venueRepo.findById(id).orElseThrow(() -> new ResourceNotFoundException("공연장을 찾을 수 없습니다: " + id));
        if (req.getVersion() == null || !req.getVersion().equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String before = existing.getName() + " (v" + existing.getVersion() + ")";
        applyVenue(existing, req, auth);
        BookingVenue saved = venueRepo.saveAndFlush(existing);
        auditService.record(auth, "UPDATE", "BOOKING_VENUE", String.valueOf(saved.getId()), before, saved);
        return saved;
    }

    @Transactional
    public void deleteVenue(Long id, Long expectedVersion, Authentication auth) {
        BookingVenue existing = venueRepo.findById(id).orElseThrow(() -> new ResourceNotFoundException("공연장을 찾을 수 없습니다: " + id));
        if (expectedVersion != null && !expectedVersion.equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String before = existing.getName();
        venueRepo.delete(existing);
        venueRepo.flush();
        auditService.record(auth, "DELETE", "BOOKING_VENUE", String.valueOf(id), before, null);
    }

    // --- Contacts ---
    public List<BookingContact> listContacts() { return contactRepo.findAllByOrderByIdAsc(); }

    @Transactional
    public BookingContact createContact(ContactRequest req, Authentication auth) {
        BookingContact e = new BookingContact();
        applyContact(e, req, auth);
        BookingContact saved = contactRepo.saveAndFlush(e);
        auditService.record(auth, "CREATE", "BOOKING_CONTACT", String.valueOf(saved.getId()), null, saved);
        return saved;
    }

    @Transactional
    public BookingContact updateContact(Long id, ContactRequest req, Authentication auth) {
        BookingContact existing = contactRepo.findById(id).orElseThrow(() -> new ResourceNotFoundException("부킹 연락처를 찾을 수 없습니다: " + id));
        if (req.getVersion() == null || !req.getVersion().equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String before = existing.getOrganization() + " (v" + existing.getVersion() + ")";
        applyContact(existing, req, auth);
        BookingContact saved = contactRepo.saveAndFlush(existing);
        auditService.record(auth, "UPDATE", "BOOKING_CONTACT", String.valueOf(saved.getId()), before, saved);
        return saved;
    }

    @Transactional
    public void deleteContact(Long id, Long expectedVersion, Authentication auth) {
        BookingContact existing = contactRepo.findById(id).orElseThrow(() -> new ResourceNotFoundException("부킹 연락처를 찾을 수 없습니다: " + id));
        if (expectedVersion != null && !expectedVersion.equals(existing.getVersion())) {
            throw new BookingVersionConflictException(existing);
        }
        String before = existing.getOrganization();
        contactRepo.delete(existing);
        contactRepo.flush();
        auditService.record(auth, "DELETE", "BOOKING_CONTACT", String.valueOf(id), before, null);
    }

    private void applyWish(BookingWish e, WishRequest r, Authentication auth) {
        e.setExternalId(trimToNull(r.getExternalId()));
        e.setPriority(r.getPriority() != null && !r.getPriority().isBlank() ? r.getPriority().trim() : "Medium");
        e.setName(r.getName().trim());
        e.setCategory(trimToNull(r.getCategory()));
        e.setCity(trimToNull(r.getCity()));
        e.setWindowLabel(trimToNull(r.getWindowLabel()));
        e.setPerson(trimToNull(r.getPerson()));
        e.setEmail(trimToNull(r.getEmail()));
        e.setStage(trimToNull(r.getStage()));
        e.setContacted(r.isContacted());
        e.setBooked(r.isBooked());
        e.setNotes(trimToNull(r.getNotes()));
        e.setLink(trimToNull(r.getLink()));
        e.setUpdatedBy(BookingAuditService.resolveActors(auth).effectiveUsername());
        e.setUpdatedAt(clock.instant());
    }

    private void applyLead(BookingFestivalLead e, LeadRequest r, Authentication auth) {
        e.setExternalId(trimToNull(r.getExternalId()));
        e.setName(r.getName().trim());
        e.setDates(trimToNull(r.getDates()));
        e.setDeadline(trimToNull(r.getDeadline()));
        e.setStage(trimToNull(r.getStage()));
        e.setCity(trimToNull(r.getCity()));
        e.setNotes(trimToNull(r.getNotes()));
        e.setFollowup(trimToNull(r.getFollowup()));
        e.setLink(trimToNull(r.getLink()));
        e.setUpdatedBy(BookingAuditService.resolveActors(auth).effectiveUsername());
        e.setUpdatedAt(clock.instant());
    }

    private void applyVenue(BookingVenue e, VenueRequest r, Authentication auth) {
        e.setExternalId(trimToNull(r.getExternalId()));
        e.setYearLabel(trimToNull(r.getYearLabel()));
        e.setName(r.getName().trim());
        e.setCity(trimToNull(r.getCity()));
        e.setPreviousDate(trimToNull(r.getPreviousDate()));
        e.setWindowLabel(trimToNull(r.getWindowLabel()));
        e.setOutreach(trimToNull(r.getOutreach()));
        e.setSource(trimToNull(r.getSource()));
        e.setUpdatedBy(BookingAuditService.resolveActors(auth).effectiveUsername());
        e.setUpdatedAt(clock.instant());
    }

    private void applyContact(BookingContact e, ContactRequest r, Authentication auth) {
        e.setExternalId(trimToNull(r.getExternalId()));
        e.setOrganization(r.getOrganization().trim());
        e.setCity(trimToNull(r.getCity()));
        e.setPerson(trimToNull(r.getPerson()));
        e.setRole(trimToNull(r.getRole()));
        e.setEmail(trimToNull(r.getEmail()));
        e.setPhone(trimToNull(r.getPhone()));
        e.setNotes(trimToNull(r.getNotes()));
        e.setReference(trimToNull(r.getReference()));
        e.setUpdatedBy(BookingAuditService.resolveActors(auth).effectiveUsername());
        e.setUpdatedAt(clock.instant());
    }

    private static String trimToNull(String v) {
        if (v == null) return null;
        String t = v.trim();
        return t.isEmpty() ? null : t;
    }
}
