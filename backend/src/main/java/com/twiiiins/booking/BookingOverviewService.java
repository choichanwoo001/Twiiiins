package com.twiiiins.booking;

import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class BookingOverviewService {

    private final BookingDayRepository dayRepo;
    private final BookingConcertRepository concertRepo;
    private final BookingTourWindowRepository windowRepo;
    private final BookingWishRepository wishRepo;
    private final BookingFestivalLeadRepository leadRepo;
    private final BookingVenueRepository venueRepo;
    private final BookingContactRepository contactRepo;
    private final Clock clock;

    public Map<String, Object> buildOverview(Integer yearParam, Authentication auth) {
        int year = yearParam != null ? yearParam : 2027;
        boolean includePrivate = auth != null && auth.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN") || a.getAuthority().equals("ROLE_SUPER_ADMIN"));

        List<BookingDay> yearDays = dayRepo.findByDateBetweenOrderByDateAsc(
                LocalDate.of(year, 1, 1), LocalDate.of(year, 12, 31)
        );
        List<BookingConcert> concerts = concertRepo.findAllByOrderByDateDescIdDesc();
        List<BookingTourWindow> windows = windowRepo.findAllByOrderByIdAsc();

        long openDays = 0, fixedDays = 0, holdDays = 0, blockedDays = 0;
        Map<Integer, int[]> monthly = new LinkedHashMap<>();
        for (int m = 1; m <= 12; m++) {
            monthly.put(m, new int[4]); // [open, fixed, hold, blocked]
        }

        for (BookingDay d : yearDays) {
            int m = d.getDate().getMonthValue();
            int[] bucket = monthly.get(m);
            String st = d.getStatus() == null ? "" : d.getStatus();
            if ("Open".equalsIgnoreCase(st) || "Tour open".equalsIgnoreCase(st) || "Festival target".equalsIgnoreCase(st) || d.isAvailable()) {
                openDays++;
                bucket[0]++;
            } else if ("Fixed".equalsIgnoreCase(st) || d.isFixed()) {
                fixedDays++;
                bucket[1]++;
            } else if ("Hold".equalsIgnoreCase(st) || "Check".equalsIgnoreCase(st)) {
                holdDays++;
                bucket[2]++;
            } else if ("Blocked".equalsIgnoreCase(st)) {
                blockedDays++;
                bucket[3]++;
            }
        }

        List<Map<String, Object>> monthlyAvailability = new ArrayList<>();
        for (int m = 1; m <= 12; m++) {
            int[] b = monthly.get(m);
            monthlyAvailability.add(Map.of(
                    "month", m,
                    "open", b[0],
                    "fixed", b[1],
                    "hold", b[2],
                    "blocked", b[3]
            ));
        }

        Map<String, Integer> byYear = new TreeMap<>();
        Map<String, Integer> byKind = new LinkedHashMap<>();
        Map<String, Integer> cityCounts = new HashMap<>();
        Map<String, Integer> countryCounts = new HashMap<>();
        long needsReviewCount = 0;

        for (BookingConcert c : concerts) {
            String y = String.valueOf(c.getDate().getYear());
            byYear.merge(y, 1, Integer::sum);
            String kind = (c.getKind() == null || c.getKind().isBlank()) ? "TWIIIINS" : c.getKind();
            byKind.merge(kind, 1, Integer::sum);
            if (c.isNeedsReview()) needsReviewCount++;
            if (c.getCity() != null && !c.getCity().isBlank()) {
                String city = c.getCity().trim();
                cityCounts.merge(city, 1, Integer::sum);
                countryCounts.merge(inferCountry(city), 1, Integer::sum);
            }
        }

        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        int currentYear = today.getYear();

        long completedTwiiiinsCount = 0;
        long completedTheatreCount = 0;
        long currentYearShowsCount = 0;
        long upcomingConfirmedCount = 0;
        List<Map<String, Object>> needsReviewConcerts = new ArrayList<>();

        for (BookingConcert c : concerts) {
            if (c.isNeedsReview()) {
                Map<String, Object> rev = new LinkedHashMap<>();
                rev.put("id", c.getId());
                rev.put("date", c.getDate().toString());
                rev.put("title", c.getTitle());
                rev.put("city", c.getCity() != null ? c.getCity() : "");
                needsReviewConcerts.add(rev);
                continue;
            }
            boolean isTheatre = "Theatre".equalsIgnoreCase(c.getKind());
            if (!c.getDate().isAfter(today)) {
                if (isTheatre) {
                    completedTheatreCount++;
                } else {
                    completedTwiiiinsCount++;
                    if (c.getDate().getYear() == currentYear) {
                        currentYearShowsCount++;
                    }
                }
            } else {
                upcomingConfirmedCount++;
            }
        }

        List<BookingConcert> upcoming = concerts.stream()
                .filter(c -> !c.getDate().isBefore(today) && !c.isNeedsReview())
                .sorted(Comparator.comparing(BookingConcert::getDate))
                .limit(6)
                .toList();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("year", year);
        result.put("currentYear", currentYear);
        result.put("totalConcerts", concerts.size());
        result.put("completedTwiiiinsCount", completedTwiiiinsCount);
        result.put("completedTheatreCount", completedTheatreCount);
        result.put("currentYearShowsCount", currentYearShowsCount);
        result.put("upcomingConfirmedCount", upcomingConfirmedCount);
        result.put("needsReviewCount", needsReviewCount);
        result.put("needsReviewConcerts", needsReviewConcerts);
        result.put("tourWindowsCount", windows.size());
        result.put("openDays", openDays);
        result.put("fixedDays", fixedDays);
        result.put("holdDays", holdDays);
        result.put("blockedDays", blockedDays);
        result.put("byYear", byYear);
        result.put("byKind", byKind);
        result.put("byCity", topEntries(cityCounts, 10));
        result.put("byCountry", topEntries(countryCounts, 10));
        result.put("monthlyAvailability", monthlyAvailability);
        result.put("upcomingConcerts", upcoming);

        if (includePrivate) {
            List<BookingWish> wishes = wishRepo.findAll();
            Map<String, Object> privatePipeline = new LinkedHashMap<>();
            privatePipeline.put("wishConcertsCount", wishes.size());
            privatePipeline.put("wishContactedCount", wishes.stream().filter(BookingWish::isContacted).count());
            privatePipeline.put("wishBookedCount", wishes.stream().filter(BookingWish::isBooked).count());
            privatePipeline.put("festivalLeadsCount", leadRepo.count());
            privatePipeline.put("venuesCount", venueRepo.count());
            privatePipeline.put("contactsCount", contactRepo.count());
            result.put("privatePipeline", privatePipeline);

            List<Map<String, Object>> topWishes = wishes.stream()
                    .filter(w -> !w.isBooked())
                    .sorted(Comparator
                            .comparingInt((BookingWish w) -> "High".equalsIgnoreCase(w.getPriority()) ? 0 : "Medium".equalsIgnoreCase(w.getPriority()) ? 1 : 2)
                            .thenComparing(BookingWish::getId))
                    .limit(5)
                    .map(w -> {
                        Map<String, Object> m = new LinkedHashMap<>();
                        m.put("id", w.getId());
                        m.put("name", w.getName());
                        m.put("city", w.getCity() != null ? w.getCity() : "");
                        m.put("stage", w.getStage() != null ? w.getStage() : "Wishlist");
                        m.put("priority", w.getPriority());
                        return m;
                    })
                    .toList();
            result.put("topWishes", topWishes);
        }

        return result;
    }

    private static List<Map<String, Object>> topEntries(Map<String, Integer> counts, int limit) {
        return counts.entrySet().stream()
                .sorted((a, b) -> {
                    int cmp = Integer.compare(b.getValue(), a.getValue());
                    return cmp != 0 ? cmp : a.getKey().compareToIgnoreCase(b.getKey());
                })
                .limit(limit)
                .map(e -> Map.<String, Object>of("label", e.getKey(), "count", e.getValue()))
                .toList();
    }

    private static String inferCountry(String city) {
        String lower = city.toLowerCase(Locale.ROOT);
        if (lower.contains("korea") || lower.contains("seoul") || lower.contains("busan") || lower.contains("daegu")) return "Korea";
        if (lower.contains("austria") || lower.contains("wien") || lower.contains("vienna") || lower.contains("graz") || lower.contains("salzburg")) return "Austria";
        if (lower.contains("switzerland") || lower.contains("zürich") || lower.contains("zurich") || lower.contains("basel") || lower.contains("bern")) return "Switzerland";
        if (lower.contains("france") || lower.contains("paris") || lower.contains("lyon")) return "France";
        if (lower.contains("italy") || lower.contains("milano") || lower.contains("roma")) return "Italy";
        if (lower.contains("netherlands") || lower.contains("amsterdam")) return "Netherlands";
        if (lower.contains("uk") || lower.contains("london")) return "UK";
        int comma = city.lastIndexOf(',');
        if (comma >= 0 && comma + 1 < city.length()) {
            String suffix = city.substring(comma + 1).trim();
            if (!suffix.isEmpty()) return suffix;
        }
        return "Germany / Other";
    }
}
