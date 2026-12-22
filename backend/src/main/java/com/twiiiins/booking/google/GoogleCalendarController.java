package com.twiiiins.booking.google;

import com.twiiiins.dto.ApiResponse;
import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.AuthSessionContext;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;

@RestController
@RequestMapping("/api/booking/google-calendar")
@RequiredArgsConstructor
class GoogleCalendarController {
    private final GoogleCalendarService service;
    private final UserRepository users;

    private AuthSessionContext session(Authentication auth) {
        if (!(auth.getDetails() instanceof AuthSessionContext ctx) || ctx.impersonating()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Direct login required");
        }
        return ctx;
    }

    private Long userId(AuthSessionContext session) {
        return users.findByUsername(session.actorUsername()).filter(u -> u.isActive())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN)).getId();
    }

    @GetMapping
    ApiResponse<?> status(Authentication auth) {
        return ApiResponse.success(service.status(userId(session(auth))));
    }

    @PostMapping("/authorize")
    ApiResponse<?> authorize(Authentication auth) {
        var ctx = session(auth);
        return ApiResponse.success(Map.of("url", service.start(userId(ctx), ctx)));
    }

    record Callback(@NotBlank @Size(max = 128) String state, @NotBlank @Size(max = 4096) String code) {}

    @PostMapping("/connect")
    ApiResponse<?> connect(Authentication auth, @Valid @RequestBody Callback request) {
        var ctx = session(auth);
        var id = userId(ctx);
        service.connect(id, ctx, request.state(), request.code());
        return ApiResponse.success(service.status(id));
    }

    @PostMapping("/confirm-creation")
    ApiResponse<?> confirmCreation(Authentication auth, @RequestParam Long version) {
        var id = userId(session(auth));
        service.confirmCreation(id, version);
        return ApiResponse.success(service.status(id));
    }

    @DeleteMapping
    ApiResponse<?> disconnect(Authentication auth) {
        return ApiResponse.success(Map.of("revoked", service.disconnect(userId(session(auth)))));
    }
}
