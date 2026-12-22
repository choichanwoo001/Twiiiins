package com.twiiiins.booking;

import com.twiiiins.dto.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/booking/notifications")
@RequiredArgsConstructor
public class BookingNotificationController {
    private final BookingNotificationService notifications;

    @GetMapping
    public ApiResponse<?> list(Authentication auth) {
        return ApiResponse.success(notifications.list(auth));
    }

    @PutMapping("/{id}/read")
    public ApiResponse<?> markRead(@PathVariable long id, @RequestParam(defaultValue = "false") boolean all,
                                   Authentication auth) {
        notifications.markRead(auth, id, all);
        return ApiResponse.success("OK");
    }
}
