package com.twiiiins.booking;

import com.twiiiins.dto.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/booking")
@RequiredArgsConstructor
public class BookingOverviewController {

    private final BookingOverviewService overviewService;
    private final BookingAuditService auditService;

    @GetMapping("/overview")
    public ApiResponse<?> overview(@RequestParam(required = false) Integer year, Authentication auth) {
        return ApiResponse.success(overviewService.buildOverview(year, auth));
    }

    @GetMapping("/audit-logs")
    public ApiResponse<?> auditLogs(@RequestParam(defaultValue = "100") int limit) {
        return ApiResponse.success(auditService.listRecent(limit));
    }
}
