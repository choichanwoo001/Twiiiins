package com.twiiiins.booking;

import com.twiiiins.dto.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/booking")
@RequiredArgsConstructor
public class BookingBackupController {

    private final BookingBackupService backupService;

    @GetMapping("/export")
    public ApiResponse<?> exportAll() {
        return ApiResponse.success(backupService.exportAll());
    }

    @PostMapping("/restore/preview")
    public ApiResponse<?> preview(@RequestBody String rawJson, Authentication auth) {
        return ApiResponse.success(backupService.preview(rawJson, auth));
    }

    @PostMapping("/restore")
    public ApiResponse<?> restoreAll(@RequestBody String rawJson, Authentication auth) {
        return ApiResponse.success(backupService.restoreAll(rawJson, auth));
    }
}
