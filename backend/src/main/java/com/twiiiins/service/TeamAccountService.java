package com.twiiiins.service;

import com.twiiiins.booking.BookingAuditService;
import com.twiiiins.entity.User;
import com.twiiiins.entity.UserRole;
import com.twiiiins.exception.ResourceNotFoundException;
import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.AdminSession;
import com.twiiiins.security.AdminSessionRepository;
import com.twiiiins.security.AuthSessionContext;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class TeamAccountService {

    private final UserRepository userRepository;
    private final AdminSessionRepository sessionRepository;
    private final PasswordEncoder passwordEncoder;
    private final BookingAuditService auditService;

    public record UserSummary(Long id, String username, String role, boolean active, Instant lastLoginAt) {
        public static UserSummary from(User user) {
            return new UserSummary(
                    user.getId(),
                    user.getUsername(),
                    user.getRole() != null ? user.getRole().name() : UserRole.ADMIN.name(),
                    user.isActive(),
                    user.getLastLoginAt()
            );
        }
    }

    public List<UserSummary> listUsers() {
        return userRepository.findAll(Sort.by(Sort.Direction.ASC, "id"))
                .stream()
                .map(UserSummary::from)
                .toList();
    }

    @Transactional
    public UserSummary createUser(String username, String rawPassword, UserRole role, Boolean active, Authentication auth) {
        String trimmed = username == null ? "" : username.trim();
        if (trimmed.isEmpty() || trimmed.length() > 80) {
            throw new IllegalArgumentException("아이디는 1~80자여야 합니다.");
        }
        if (rawPassword == null || rawPassword.length() < 8) {
            throw new IllegalArgumentException("비밀번호는 8자 이상이어야 합니다.");
        }
        if (userRepository.findByUsername(trimmed).isPresent()) {
            throw new IllegalArgumentException("이미 존재하는 아이디입니다: " + trimmed);
        }

        User user = new User();
        user.setUsername(trimmed);
        user.setPassword(passwordEncoder.encode(rawPassword));
        user.setRole(role != null ? role : UserRole.BOOKING);
        user.setActive(active == null || active);
        User saved = userRepository.save(user);

        UserSummary summary = UserSummary.from(saved);
        auditService.record(auth, "CREATE", "USER", String.valueOf(saved.getId()), null, summary);
        return summary;
    }

    @Transactional
    public UserSummary updateUser(Long id, UserRole newRole, Boolean newActive, Authentication auth) {
        User target = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("사용자를 찾을 수 없습니다: " + id));
        UserSummary before = UserSummary.from(target);

        boolean willDeactivate = Boolean.FALSE.equals(newActive) && target.isActive();
        boolean willDemoteSuperAdmin = newRole != null && target.getRole() == UserRole.SUPER_ADMIN && newRole != UserRole.SUPER_ADMIN;

        if ((willDeactivate || willDemoteSuperAdmin) && countActiveSuperAdmins() <= 1 && target.getRole() == UserRole.SUPER_ADMIN && target.isActive()) {
            throw new IllegalArgumentException("마지막 활성 최상위 관리자는 비활성화하거나 강등할 수 없습니다.");
        }

        boolean invalidateSessions = false;
        if (newRole != null && newRole != target.getRole()) {
            target.setRole(newRole);
            invalidateSessions = true;
        }
        if (newActive != null && newActive != target.isActive()) {
            target.setActive(newActive);
            if (!newActive) {
                invalidateSessions = true;
            }
        }

        User saved = userRepository.save(target);
        if (invalidateSessions) {
            sessionRepository.deleteAllByUsernameOrImpersonated(saved.getUsername());
        }

        UserSummary after = UserSummary.from(saved);
        auditService.record(auth, "UPDATE", "USER", String.valueOf(saved.getId()), before, after);
        return after;
    }

    @Transactional
    public void resetPassword(Long id, String newPassword, Authentication auth) {
        if (newPassword == null || newPassword.length() < 8) {
            throw new IllegalArgumentException("새 비밀번호는 8자 이상이어야 합니다.");
        }
        User target = userRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("사용자를 찾을 수 없습니다: " + id));
        target.setPassword(passwordEncoder.encode(newPassword));
        userRepository.save(target);
        sessionRepository.deleteAllByUsernameOrImpersonated(target.getUsername());
        auditService.record(auth, "UPDATE", "USER_PASSWORD", String.valueOf(target.getId()),
                Map.of("username", target.getUsername()),
                Map.of("username", target.getUsername(), "passwordReset", true));
    }

    @Transactional
    public Map<String, Object> startImpersonation(String targetUsername, Authentication auth) {
        AuthSessionContext ctx = requireSessionContext(auth);
        if (ctx.impersonating()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이미 대리 전환 중입니다. 먼저 원래 계정으로 복귀해주세요.");
        }
        User actor = userRepository.findByUsername(ctx.actorUsername())
                .filter(u -> u.isActive() && u.getRole().isSuperAdmin())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "최상위 관리자만 대리 전환할 수 있습니다."));

        String trimmed = targetUsername == null ? "" : targetUsername.trim();
        if (trimmed.equals(actor.getUsername())) {
            throw new IllegalArgumentException("본인 계정으로는 대리 전환할 수 없습니다.");
        }

        User target = userRepository.findByUsername(trimmed)
                .orElseThrow(() -> new ResourceNotFoundException("대상 계정을 찾을 수 없습니다: " + trimmed));
        if (!target.isActive()) {
            throw new IllegalArgumentException("비활성화된 계정으로는 대리 전환할 수 없습니다.");
        }

        AdminSession session = sessionRepository.findById(ctx.tokenHash())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "세션을 찾을 수 없습니다."));
        session.setImpersonatedUsername(target.getUsername());
        sessionRepository.save(session);

        auditService.recordExplicit(
                actor.getUsername(),
                target.getUsername(),
                "IMPERSONATE_START",
                "SESSION",
                target.getUsername(),
                Map.of("effectiveUsername", actor.getUsername(), "role", actor.getRole().name()),
                Map.of("effectiveUsername", target.getUsername(), "role", target.getRole().name())
        );

        return sessionPayload(target.getUsername(), target.getRole(), actor.getUsername(), true);
    }

    @Transactional
    public Map<String, Object> exitImpersonation(Authentication auth) {
        AuthSessionContext ctx = requireSessionContext(auth);
        if (!ctx.impersonating()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "현재 대리 전환 상태가 아닙니다.");
        }
        User actor = userRepository.findByUsername(ctx.actorUsername())
                .filter(u -> u.isActive() && u.getRole().isSuperAdmin())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "최상위 관리자 권한이 필요합니다."));

        AdminSession session = sessionRepository.findById(ctx.tokenHash())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "세션을 찾을 수 없습니다."));
        String previousEffective = session.getImpersonatedUsername();
        session.setImpersonatedUsername(null);
        sessionRepository.save(session);

        auditService.recordExplicit(
                actor.getUsername(),
                actor.getUsername(),
                "IMPERSONATE_END",
                "SESSION",
                previousEffective,
                Map.of("effectiveUsername", previousEffective),
                Map.of("effectiveUsername", actor.getUsername(), "role", actor.getRole().name())
        );

        return sessionPayload(actor.getUsername(), actor.getRole(), actor.getUsername(), false);
    }

    private long countActiveSuperAdmins() {
        return userRepository.findAll().stream()
                .filter(u -> u.isActive() && u.getRole() == UserRole.SUPER_ADMIN)
                .count();
    }

    private AuthSessionContext requireSessionContext(Authentication auth) {
        if (auth == null || !(auth.getDetails() instanceof AuthSessionContext ctx)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "유효한 세션 토큰이 필요합니다.");
        }
        return ctx;
    }

    private Map<String, Object> sessionPayload(String username, UserRole role, String actorUsername, boolean impersonating) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("username", username);
        map.put("role", role.name());
        map.put("actorUsername", actorUsername);
        map.put("impersonating", impersonating);
        return map;
    }
}
