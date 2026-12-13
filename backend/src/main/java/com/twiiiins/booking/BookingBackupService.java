package com.twiiiins.booking;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.*;

@Slf4j
@Service
@RequiredArgsConstructor
public class BookingBackupService {

    public static final int MAX_RESTORE_BYTES = 3 * 1024 * 1024; // 3MB
    private static final List<String> REQUIRED_ARRAYS = List.of(
            "days", "history", "wishes", "leads", "venues", "contacts", "windows"
    );

    private final BookingDayRepository dayRepo;
    private final BookingConcertRepository concertRepo;
    private final BookingTourWindowRepository windowRepo;
    private final BookingWishRepository wishRepo;
    private final BookingFestivalLeadRepository leadRepo;
    private final BookingVenueRepository venueRepo;
    private final BookingContactRepository contactRepo;
    private final BookingAuditService auditService;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    @Value("${app.booking.backup-dir:./private_backups}")
    private String backupDir;

    @Transactional(readOnly = true)
    public Map<String, Object> exportAll() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("version", 2);
        out.put("project", "TWIIIINS Booking HQ");
        out.put("exportedAt", clock.instant().toString());
        out.put("days", dayRepo.findAllByOrderByDateAsc().stream().map(this::toDayJson).toList());
        out.put("history", concertRepo.findAllByOrderByDateDescIdDesc().stream().map(this::toConcertJson).toList());
        out.put("wishes", wishRepo.findAllByOrderByIdAsc().stream().map(this::toWishJson).toList());
        out.put("leads", leadRepo.findAllByOrderByIdAsc().stream().map(this::toLeadJson).toList());
        out.put("venues", venueRepo.findAllByOrderByIdAsc().stream().map(this::toVenueJson).toList());
        out.put("contacts", contactRepo.findAllByOrderByIdAsc().stream().map(this::toContactJson).toList());
        out.put("windows", windowRepo.findAllByOrderByIdAsc().stream().map(this::toWindowJson).toList());
        return out;
    }

    private record RestorePlan(List<BookingDay> days, List<BookingConcert> history, List<BookingWish> wishes,
                               List<BookingFestivalLead> leads, List<BookingVenue> venues,
                               List<BookingContact> contacts, List<BookingTourWindow> windows) {
        Map<String, Integer> counts() {
            Map<String, Integer> counts = new LinkedHashMap<>();
            counts.put("days", days.size());
            counts.put("history", history.size());
            counts.put("wishes", wishes.size());
            counts.put("leads", leads.size());
            counts.put("venues", venues.size());
            counts.put("contacts", contacts.size());
            counts.put("windows", windows.size());
            return counts;
        }
    }

    public Map<String, Integer> preview(String rawJson, Authentication auth) {
        return prepare(rawJson, auth, clock.instant()).counts();
    }

    private RestorePlan prepare(String rawJson, Authentication auth, Instant now) {
        if (rawJson == null || rawJson.isBlank()) {
            throw new IllegalArgumentException("복원할 JSON 본문이 비어 있습니다.");
        }
        byte[] utf8 = rawJson.getBytes(StandardCharsets.UTF_8);
        if (utf8.length > MAX_RESTORE_BYTES) {
            throw new IllegalArgumentException("JSON 용량은 최대 3MB 이하여야 합니다.");
        }

        JsonNode root;
        try {
            root = objectMapper.readTree(rawJson);
        } catch (IOException e) {
            throw new IllegalArgumentException("유효한 JSON 형식이 아닙니다: " + e.getMessage());
        }
        if (root == null || !root.isObject()) {
            throw new IllegalArgumentException("최상위 JSON은 객체여야 합니다.");
        }
        for (String key : REQUIRED_ARRAYS) {
            if (!root.has(key) || !root.get(key).isArray()) {
                throw new IllegalArgumentException("필수 배열 키가 누락되었거나 형식이 잘못되었습니다: " + key);
            }
        }

        String actor = BookingAuditService.resolveActors(auth).effectiveUsername();
        return new RestorePlan(parseDays(root.get("days"), actor, now),
                parseConcerts(root.get("history"), actor, now), parseWishes(root.get("wishes"), actor, now),
                parseLeads(root.get("leads"), actor, now), parseVenues(root.get("venues"), actor, now),
                parseContacts(root.get("contacts"), actor, now), parseWindows(root.get("windows"), actor, now));
    }

    @Transactional
    public Map<String, Object> restoreAll(String rawJson, Authentication auth) {
        Instant now = clock.instant();
        RestorePlan plan = prepare(rawJson, auth, now);
        dayRepo.lockSchedule();
        Map<String, Object> beforeCounts = currentCounts();
        // Layer 1: Write automatic pre-restore snapshot to server-private directory
        String snapshotFile = writePreRestoreSnapshot(now);

        // Single transaction replace of all 7 booking_* tables (audit logs & public tables untouched)
        dayRepo.deleteAllInBatch();
        concertRepo.deleteAllInBatch();
        windowRepo.deleteAllInBatch();
        wishRepo.deleteAllInBatch();
        leadRepo.deleteAllInBatch();
        venueRepo.deleteAllInBatch();
        contactRepo.deleteAllInBatch();
        dayRepo.flush();

        dayRepo.saveAll(plan.days());
        concertRepo.saveAll(plan.history());
        windowRepo.saveAll(plan.windows());
        wishRepo.saveAll(plan.wishes());
        leadRepo.saveAll(plan.leads());
        venueRepo.saveAll(plan.venues());
        contactRepo.saveAll(plan.contacts());
        dayRepo.flush();

        var afterCounts = plan.counts();

        // Layer 3: Record audit log
        auditService.record(auth, "RESTORE", "BOOKING_BACKUP", snapshotFile, beforeCounts, afterCounts);

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("snapshotFile", snapshotFile);
        response.put("previousCounts", beforeCounts);
        response.put("counts", afterCounts);
        return response;
    }

    private String writePreRestoreSnapshot(Instant now) {
        try {
            Path dir = Paths.get(backupDir).toAbsolutePath().normalize();
            Files.createDirectories(dir);
            String stamp = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss-SSS").withZone(ZoneOffset.UTC).format(now);
            String filename = "pre-restore-" + stamp + ".json";
            Path target = dir.resolve(filename);
            byte[] bytes = objectMapper.writerWithDefaultPrettyPrinter().writeValueAsBytes(exportAll());
            Files.write(target, bytes);
            log.info("Booking HQ pre-restore snapshot saved: {}", target);
            return filename;
        } catch (IOException e) {
            throw new IllegalStateException("복원 전 자동 스냅샷 저장에 실패해 복원을 중단했습니다: " + e.getMessage(), e);
        }
    }

    private Map<String, Object> currentCounts() {
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("days", dayRepo.count());
        counts.put("history", concertRepo.count());
        counts.put("wishes", wishRepo.count());
        counts.put("leads", leadRepo.count());
        counts.put("venues", venueRepo.count());
        counts.put("contacts", contactRepo.count());
        counts.put("windows", windowRepo.count());
        return counts;
    }

    private List<BookingDay> parseDays(JsonNode arr, String actor, Instant now) {
        Map<LocalDate, BookingDay> dedup = new LinkedHashMap<>();
        for (JsonNode n : arr) {
            LocalDate date = parseRequiredDate(n.path("date").asText(null), "days.date");
            String status = textOrDefault(n, "status", "Not specified");
            String availability = textOrNull(n, "availability");
            String title = textOrNull(n, "title");
            String city = textOrNull(n, "city");
            String contact = textOrNull(n, "contact");
            String notes = textOrNull(n, "notes");
            boolean festival = n.path("festival").asBoolean(false);
            boolean privateEvent = n.has("privateEvent") ? n.path("privateEvent").asBoolean(false) : n.path("private").asBoolean(false);
            boolean wedding = n.path("wedding").asBoolean(false);
            boolean fixed = n.path("fixed").asBoolean(false);
            boolean available = n.path("available").asBoolean(false);

            // Sparse storage rule: skip completely empty 'Not specified' placeholder days
            boolean isEmptyPlaceholder = "Not specified".equalsIgnoreCase(status)
                    && (availability == null || "Not specified".equalsIgnoreCase(availability))
                    && title == null && city == null && contact == null && notes == null
                    && !festival && !privateEvent && !wedding && !fixed && !available;
            if (isEmptyPlaceholder) {
                continue;
            }

            BookingDay d = new BookingDay();
            d.setDate(date);
            d.applyStatus(status, fixed, available);
            d.setAvailability(availability);
            d.setTitle(title);
            d.setCity(city);
            d.setContact(contact);
            d.setNotes(notes);
            d.setFestival(festival);
            d.setPrivateEvent(privateEvent);
            d.setWedding(wedding);
            d.setUpdatedBy(actor);
            d.setUpdatedAt(now);
            dedup.put(date, d);
        }
        return new ArrayList<>(dedup.values());
    }

    private List<BookingConcert> parseConcerts(JsonNode arr, String actor, Instant now) {
        List<BookingConcert> list = new ArrayList<>();
        for (JsonNode n : arr) {
            BookingConcert c = new BookingConcert();
            c.setExternalId(textOrNull(n, "id"));
            c.setDate(parseRequiredDate(n.path("date").asText(null), "history.date"));
            String endStr = textOrNull(n, "endDate");
            c.setEndDate(endStr != null ? parseRequiredDate(endStr, "history.endDate") : null);
            String title = textOrNull(n, "title");
            if (title == null) throw new IllegalArgumentException("history.title은 필수입니다.");
            c.setTitle(title);
            c.setCity(textOrNull(n, "city"));
            c.setLocationCity(textOrNull(n, "locationCity"));
            c.setCountry(textOrNull(n, "country"));
            c.setShowType(textOrNull(n, "showType"));
            c.setKind(textOrDefault(n, "kind", "TWIIIINS"));
            c.setNotes(textOrNull(n, "notes"));
            c.setNeedsReview(n.path("needsReview").asBoolean(false));
            c.setUpdatedBy(actor);
            c.setUpdatedAt(now);
            list.add(c);
        }
        return list;
    }

    private List<BookingWish> parseWishes(JsonNode arr, String actor, Instant now) {
        List<BookingWish> list = new ArrayList<>();
        for (JsonNode n : arr) {
            BookingWish w = new BookingWish();
            w.setExternalId(textOrNull(n, "id"));
            w.setPriority(textOrDefault(n, "priority", "Medium"));
            String name = textOrNull(n, "name");
            if (name == null) throw new IllegalArgumentException("wishes.name은 필수입니다.");
            w.setName(name);
            w.setCategory(textOrNull(n, "category"));
            w.setCity(textOrNull(n, "city"));
            w.setWindowLabel(n.has("windowLabel") ? textOrNull(n, "windowLabel") : textOrNull(n, "window"));
            w.setPerson(textOrNull(n, "person"));
            w.setEmail(textOrNull(n, "email"));
            w.setStage(textOrNull(n, "stage"));
            w.setContacted(n.path("contacted").asBoolean(false));
            w.setBooked(n.path("booked").asBoolean(false));
            w.setNotes(textOrNull(n, "notes"));
            w.setLink(textOrNull(n, "link"));
            w.setUpdatedBy(actor);
            w.setUpdatedAt(now);
            list.add(w);
        }
        return list;
    }

    private List<BookingFestivalLead> parseLeads(JsonNode arr, String actor, Instant now) {
        List<BookingFestivalLead> list = new ArrayList<>();
        for (JsonNode n : arr) {
            BookingFestivalLead l = new BookingFestivalLead();
            l.setExternalId(textOrNull(n, "id"));
            String name = textOrNull(n, "name");
            if (name == null) throw new IllegalArgumentException("leads.name은 필수입니다.");
            l.setName(name);
            l.setDates(textOrNull(n, "dates"));
            l.setDeadline(textOrNull(n, "deadline"));
            l.setStage(textOrNull(n, "stage"));
            l.setCity(textOrNull(n, "city"));
            l.setNotes(textOrNull(n, "notes"));
            l.setFollowup(textOrNull(n, "followup"));
            l.setLink(textOrNull(n, "link"));
            l.setUpdatedBy(actor);
            l.setUpdatedAt(now);
            list.add(l);
        }
        return list;
    }

    private List<BookingVenue> parseVenues(JsonNode arr, String actor, Instant now) {
        List<BookingVenue> list = new ArrayList<>();
        for (JsonNode n : arr) {
            BookingVenue v = new BookingVenue();
            v.setExternalId(textOrNull(n, "id"));
            v.setYearLabel(n.has("yearLabel") ? textOrNull(n, "yearLabel") : textOrNull(n, "year"));
            String name = textOrNull(n, "name");
            if (name == null) throw new IllegalArgumentException("venues.name은 필수입니다.");
            v.setName(name);
            v.setCity(textOrNull(n, "city"));
            v.setPreviousDate(textOrNull(n, "previousDate"));
            v.setWindowLabel(n.has("windowLabel") ? textOrNull(n, "windowLabel") : textOrNull(n, "window"));
            v.setOutreach(textOrNull(n, "outreach"));
            v.setSource(textOrNull(n, "source"));
            v.setUpdatedBy(actor);
            v.setUpdatedAt(now);
            list.add(v);
        }
        return list;
    }

    private List<BookingContact> parseContacts(JsonNode arr, String actor, Instant now) {
        List<BookingContact> list = new ArrayList<>();
        for (JsonNode n : arr) {
            BookingContact c = new BookingContact();
            c.setExternalId(textOrNull(n, "id"));
            String org = textOrNull(n, "organization");
            if (org == null) throw new IllegalArgumentException("contacts.organization은 필수입니다.");
            c.setOrganization(org);
            c.setCity(textOrNull(n, "city"));
            c.setPerson(textOrNull(n, "person"));
            c.setRole(textOrNull(n, "role"));
            c.setEmail(textOrNull(n, "email"));
            c.setPhone(textOrNull(n, "phone"));
            c.setNotes(textOrNull(n, "notes"));
            c.setReference(textOrNull(n, "reference"));
            c.setUpdatedBy(actor);
            c.setUpdatedAt(now);
            list.add(c);
        }
        return list;
    }

    private List<BookingTourWindow> parseWindows(JsonNode arr, String actor, Instant now) {
        List<BookingTourWindow> list = new ArrayList<>();
        for (JsonNode n : arr) {
            BookingTourWindow w = new BookingTourWindow();
            w.setExternalId(textOrNull(n, "id"));
            w.setMonth(textOrNull(n, "month"));
            String dates = textOrNull(n, "dates");
            if (dates == null) throw new IllegalArgumentException("windows.dates는 필수입니다.");
            w.setDates(dates);
            w.setStatus(textOrDefault(n, "status", "Tour open"));
            w.setOccasion(textOrNull(n, "occasion"));
            w.setArea(textOrNull(n, "area"));
            w.setAction(textOrNull(n, "action"));
            w.setUpdatedBy(actor);
            w.setUpdatedAt(now);
            list.add(w);
        }
        return list;
    }

    private Map<String, Object> toDayJson(BookingDay d) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("date", d.getDate().toString());
        m.put("status", d.getStatus());
        m.put("availability", nullToEmpty(d.getAvailability()));
        m.put("title", nullToEmpty(d.getTitle()));
        m.put("city", nullToEmpty(d.getCity()));
        m.put("contact", nullToEmpty(d.getContact()));
        m.put("notes", nullToEmpty(d.getNotes()));
        m.put("festival", d.isFestival());
        m.put("private", d.isPrivateEvent());
        m.put("wedding", d.isWedding());
        m.put("fixed", d.isFixed());
        m.put("available", d.isAvailable());
        return m;
    }

    private Map<String, Object> toConcertJson(BookingConcert c) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", c.getExternalId() != null ? c.getExternalId() : "hist-" + c.getId());
        m.put("date", c.getDate().toString());
        m.put("endDate", c.getEndDate() != null ? c.getEndDate().toString() : "");
        m.put("title", c.getTitle());
        m.put("city", nullToEmpty(c.getCity()));
        m.put("locationCity", nullToEmpty(c.getLocationCity()));
        m.put("country", nullToEmpty(c.getCountry()));
        m.put("showType", nullToEmpty(c.getShowType()));
        m.put("kind", c.getKind());
        m.put("notes", nullToEmpty(c.getNotes()));
        m.put("needsReview", c.isNeedsReview());
        return m;
    }

    private Map<String, Object> toWishJson(BookingWish w) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", w.getExternalId() != null ? w.getExternalId() : "w-" + w.getId());
        m.put("priority", w.getPriority());
        m.put("name", w.getName());
        m.put("category", nullToEmpty(w.getCategory()));
        m.put("city", nullToEmpty(w.getCity()));
        m.put("window", nullToEmpty(w.getWindowLabel()));
        m.put("person", nullToEmpty(w.getPerson()));
        m.put("email", nullToEmpty(w.getEmail()));
        m.put("stage", nullToEmpty(w.getStage()));
        m.put("contacted", w.isContacted());
        m.put("booked", w.isBooked());
        m.put("notes", nullToEmpty(w.getNotes()));
        m.put("link", nullToEmpty(w.getLink()));
        return m;
    }

    private Map<String, Object> toLeadJson(BookingFestivalLead l) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", l.getExternalId() != null ? l.getExternalId() : "l-" + l.getId());
        m.put("name", l.getName());
        m.put("dates", nullToEmpty(l.getDates()));
        m.put("deadline", nullToEmpty(l.getDeadline()));
        m.put("stage", nullToEmpty(l.getStage()));
        m.put("city", nullToEmpty(l.getCity()));
        m.put("notes", nullToEmpty(l.getNotes()));
        m.put("followup", nullToEmpty(l.getFollowup()));
        m.put("link", nullToEmpty(l.getLink()));
        return m;
    }

    private Map<String, Object> toVenueJson(BookingVenue v) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", v.getExternalId() != null ? v.getExternalId() : "v-" + v.getId());
        m.put("year", nullToEmpty(v.getYearLabel()));
        m.put("name", v.getName());
        m.put("city", nullToEmpty(v.getCity()));
        m.put("previousDate", nullToEmpty(v.getPreviousDate()));
        m.put("window", nullToEmpty(v.getWindowLabel()));
        m.put("outreach", nullToEmpty(v.getOutreach()));
        m.put("source", nullToEmpty(v.getSource()));
        return m;
    }

    private Map<String, Object> toContactJson(BookingContact c) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", c.getExternalId() != null ? c.getExternalId() : "c-" + c.getId());
        m.put("organization", c.getOrganization());
        m.put("city", nullToEmpty(c.getCity()));
        m.put("person", nullToEmpty(c.getPerson()));
        m.put("role", nullToEmpty(c.getRole()));
        m.put("email", nullToEmpty(c.getEmail()));
        m.put("phone", nullToEmpty(c.getPhone()));
        m.put("notes", nullToEmpty(c.getNotes()));
        m.put("reference", nullToEmpty(c.getReference()));
        return m;
    }

    private Map<String, Object> toWindowJson(BookingTourWindow w) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", w.getExternalId() != null ? w.getExternalId() : "t-" + w.getId());
        m.put("month", nullToEmpty(w.getMonth()));
        m.put("dates", w.getDates());
        m.put("status", w.getStatus());
        m.put("occasion", nullToEmpty(w.getOccasion()));
        m.put("area", nullToEmpty(w.getArea()));
        m.put("action", nullToEmpty(w.getAction()));
        return m;
    }

    private static LocalDate parseRequiredDate(String raw, String field) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException(field + " 날짜가 비어 있습니다.");
        }
        try {
            return LocalDate.parse(raw.trim());
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException(field + " 날짜 형식이 잘못되었습니다 (YYYY-MM-DD): " + raw);
        }
    }

    private static String textOrNull(JsonNode node, String field) {
        JsonNode child = node.get(field);
        if (child == null || child.isNull()) return null;
        String val = child.asText("").trim();
        return val.isEmpty() ? null : val;
    }

    private static String textOrDefault(JsonNode node, String field, String fallback) {
        String val = textOrNull(node, field);
        return val != null ? val : fallback;
    }

    private static String nullToEmpty(String s) {
        return s == null ? "" : s;
    }
}
