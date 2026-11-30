package com.twiiiins.service;

import com.twiiiins.dto.LoginRequest;
import com.twiiiins.dto.LoginResponse;
import com.twiiiins.dto.request.ChangePasswordRequest;
import com.twiiiins.entity.User;
import com.twiiiins.entity.UserRole;
import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.AdminSession;
import com.twiiiins.security.AdminSessionRepository;
import com.twiiiins.security.Tokens;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;

@Slf4j
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class AuthService {
    public static final long DEFAULT_SESSION_SECONDS = 8L * 3600L;
    public static final long REMEMBER_ME_SESSION_SECONDS = 30L * 24L * 3600L;

    private final Clock clock;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final AdminSessionRepository sessions;

    @Transactional
    public LoginResponse login(LoginRequest request) {
        log.debug("로그인 시도: username = {}", request.getUsername());

        User user = userRepository.findByUsername(request.getUsername())
                .orElseThrow(() -> {
                    log.warn("로그인 실패: 존재하지 않는 사용자 - {}", request.getUsername());
                    return new IllegalArgumentException("아이디 또는 비밀번호가 올바르지 않습니다.");
                });

        if (!user.isActive()) {
            log.warn("로그인 실패: 비활성화된 계정 - {}", request.getUsername());
            throw new IllegalArgumentException("비활성화된 계정입니다. 관리자에게 문의해주세요.");
        }

        if (!passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            log.warn("로그인 실패: 비밀번호 불일치 - {}", request.getUsername());
            throw new IllegalArgumentException("아이디 또는 비밀번호가 올바르지 않습니다.");
        }

        Instant now = clock.instant();
        user.setLastLoginAt(now);
        userRepository.save(user);

        long ttlSeconds = request.isRememberMe() ? REMEMBER_ME_SESSION_SECONDS : DEFAULT_SESSION_SECONDS;
        String token = Tokens.random();
        var session = new AdminSession();
        session.setTokenHash(Tokens.hash(token));
        session.setUsername(user.getUsername());
        session.setExpiresAt(now.plusSeconds(ttlSeconds));
        sessions.save(session);

        UserRole role = user.getRole() != null ? user.getRole() : UserRole.ADMIN;
        log.info("로그인 성공: {} (role={}, rememberMe={})", user.getUsername(), role, request.isRememberMe());
        return new LoginResponse(
                user.getUsername(),
                "로그인에 성공했습니다.",
                token,
                session.getExpiresAt(),
                role.name(),
                user.getUsername(),
                false
        );
    }

    @Transactional
    public void changeOwnPassword(String username, ChangePasswordRequest request) {
        User user = userRepository.findByUsername(username)
                .orElseThrow(() -> new IllegalArgumentException("사용자를 찾을 수 없습니다."));
        if (!passwordEncoder.matches(request.getCurrentPassword(), user.getPassword())) {
            throw new IllegalArgumentException("현재 비밀번호가 올바르지 않습니다.");
        }
        user.setPassword(passwordEncoder.encode(request.getNewPassword()));
        userRepository.save(user);
        sessions.deleteAllByUsernameOrImpersonated(user.getUsername());
    }
}
