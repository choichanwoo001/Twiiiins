package com.twiiiins.controller;

import com.twiiiins.dto.ApiResponse;
import com.twiiiins.entity.UserRole;
import com.twiiiins.service.TeamAccountService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class TeamAccountController {

    private final TeamAccountService teamAccountService;

    @Data
    public static class CreateUserRequest {
        @NotBlank(message = "아이디는 필수입니다.")
        @Size(max = 80)
        private String username;

        @NotBlank(message = "비밀번호는 필수입니다.")
        @Size(min = 8, max = 128)
        private String password;

        private UserRole role = UserRole.BOOKING;
        private Boolean active = true;
    }

    @Data
    public static class UpdateUserRequest {
        private UserRole role;
        private Boolean active;
    }

    @Data
    public static class ResetPasswordRequest {
        @NotBlank(message = "새 비밀번호는 필수입니다.")
        @Size(min = 8, max = 128)
        private String newPassword;
    }

    @Data
    public static class ImpersonateRequest {
        @NotBlank(message = "대상 아이디는 필수입니다.")
        private String username;
    }

    @GetMapping("/users")
    public ApiResponse<?> listUsers() {
        return ApiResponse.success(teamAccountService.listUsers());
    }

    @PostMapping("/users")
    public ApiResponse<?> createUser(@Valid @RequestBody CreateUserRequest req, Authentication auth) {
        return ApiResponse.success(
                teamAccountService.createUser(req.getUsername(), req.getPassword(), req.getRole(), req.getActive(), auth)
        );
    }

    @PutMapping("/users/{id}")
    public ApiResponse<?> updateUser(@PathVariable Long id, @RequestBody UpdateUserRequest req, Authentication auth) {
        return ApiResponse.success(
                teamAccountService.updateUser(id, req.getRole(), req.getActive(), auth)
        );
    }

    @PostMapping("/users/{id}/reset-password")
    public ApiResponse<?> resetPassword(@PathVariable Long id, @Valid @RequestBody ResetPasswordRequest req, Authentication auth) {
        teamAccountService.resetPassword(id, req.getNewPassword(), auth);
        return ApiResponse.success("비밀번호가 초기화되었습니다.");
    }

    @PostMapping("/impersonate")
    public ApiResponse<?> startImpersonation(@Valid @RequestBody ImpersonateRequest req, Authentication auth) {
        return ApiResponse.success(teamAccountService.startImpersonation(req.getUsername(), auth));
    }

    @PostMapping("/impersonate/exit")
    public ApiResponse<?> exitImpersonation(Authentication auth) {
        return ApiResponse.success(teamAccountService.exitImpersonation(auth));
    }
}
