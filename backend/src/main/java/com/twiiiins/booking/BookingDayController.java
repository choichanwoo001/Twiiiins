package com.twiiiins.booking;

import com.twiiiins.dto.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/booking/days")
@RequiredArgsConstructor
public class BookingDayController {

    private final BookingDayService service;

    @GetMapping
    public ApiResponse<?> list(
            @RequestParam(required = false) Integer year,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to
    ) {
        return ApiResponse.success(service.list(year, from, to));
    }

    @PostMapping("/range/preview")
    public ApiResponse<?> preview(@RequestBody BookingDayService.RangeRequest range) {
        return ApiResponse.success(service.preview(range));
    }

    @PostMapping("/range")
    public ApiResponse<?> applyRange(@RequestBody BookingDayService.RangeRequest range, Authentication auth) {
        return ApiResponse.success(service.applyRange(range, auth));
    }

    @PutMapping("/{date}")
    public ApiResponse<?> upsert(
            @PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestBody BookingDayService.DayUpsertRequest request,
            Authentication auth
    ) {
        return ApiResponse.success(service.upsert(date, request, auth));
    }

    @DeleteMapping("/{date}")
    public ApiResponse<?> delete(
            @PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam(required = false) Long version,
            Authentication auth
    ) {
        service.delete(date, version, auth);
        return ApiResponse.success("Deleted");
    }
}
