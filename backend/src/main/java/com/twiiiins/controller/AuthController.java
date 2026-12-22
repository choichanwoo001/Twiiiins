package com.twiiiins.controller;

import com.twiiiins.dto.ApiResponse;
import com.twiiiins.dto.LoginRequest;
import com.twiiiins.dto.LoginResponse;
import com.twiiiins.dto.request.ChangePasswordRequest;
import com.twiiiins.entity.UserRole;
import com.twiiiins.newsletter.RequestThrottle;
import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.AdminSessionRepository;
import com.twiiiins.security.AuthSessionContext;
import com.twiiiins.security.Tokens;
import com.twiiiins.service.AuthService;
import com.twiiiins.util.ResponseUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.lang.NonNull;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.LinkedHashMap;
import java.util.Map;

@Slf4j
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;
    private final AdminSessionRepository sessions;
    private final UserRepository userRepository;
    private final RequestThrottle throttle;

    @GetMapping("/me")
    public ApiResponse<?> me(Authentication authentication) {
        Map<String, Object> data = new LinkedHashMap<>();
        if (authentication.getDetails() instanceof AuthSessionContext ctx) {
            data.put("username", ctx.effectiveUsername());
            data.put("role", ctx.role().name());
            data.put("actorUsername", ctx.actorUsername());
            data.put("impersonating", ctx.impersonating());
        } else {
            String username = authentication.getName();
            String role = userRepository.findByUsername(username)
                    .map(u -> u.getRole() != null ? u.getRole().name() : UserRole.ADMIN.name())
                    .orElseGet(() -> authentication.getAuthorities().stream()
                            .map(a -> a.getAuthority().replaceFirst("^ROLE_", ""))
                            .findFirst()
                            .orElse(UserRole.ADMIN.name()));
            data.put("username", username);
            data.put("role", role);
            data.put("actorUsername", username);
            data.put("impersonating", false);
        }
        return ApiResponse.success(data);
    }

    @PostMapping("/logout")
    public ApiResponse<?> logout(@RequestHeader(value = "Authorization", required = false) String authorization) {
        if (authorization != null && authorization.startsWith("Bearer ")) {
            sessions.deleteById(Tokens.hash(authorization.substring(7)));
        }
        return ApiResponse.success("Logged out");
    }

    @PostMapping("/change-password")
    public ApiResponse<?> changePassword(@Valid @RequestBody ChangePasswordRequest request, Authentication authentication) {
        if (authentication.getDetails() instanceof AuthSessionContext ctx && ctx.impersonating()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "대리 전환 중에는 본인 비밀번호를 변경할 수 없습니다.");
        }
        authService.changeOwnPassword(authentication.getName(), request);
        return ApiResponse.success("비밀번호가 변경되었습니다. 다시 로그인해주세요.");
    }

    @PostMapping("/login")
    public ResponseEntity<ApiResponse<LoginResponse>> login(@Valid @RequestBody @NonNull LoginRequest request, HttpServletRequest http) {
        if (!throttle.allow("login:" + http.getRemoteAddr(), 10, 900)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Please try again later.");
        }
        log.info("로그인 요청: username = {}", request.getUsername());
        LoginResponse response = authService.login(request);
        return ResponseUtil.success(response, "로그인에 성공했습니다.");
    }
}
