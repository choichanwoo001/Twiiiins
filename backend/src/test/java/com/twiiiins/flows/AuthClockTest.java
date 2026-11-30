package com.twiiiins.flows;

import com.twiiiins.dto.LoginRequest;
import com.twiiiins.entity.User;
import com.twiiiins.entity.UserRole;
import com.twiiiins.repository.UserRepository;
import com.twiiiins.security.*;
import com.twiiiins.service.AuthService;
import org.junit.jupiter.api.*;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.*;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.*;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AuthClockTest {
    final Clock clock = Clock.fixed(Instant.parse("2026-10-31T00:00:00Z"), ZoneOffset.UTC);

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void sessionExpirationIsEightHoursByDefaultAndThirtyDaysWhenRememberMeIsChecked() {
        var users = mock(UserRepository.class);
        var passwords = mock(PasswordEncoder.class);
        var sessions = mock(AdminSessionRepository.class);
        var account = new User();
        account.setUsername("admin");
        account.setPassword("hashed");
        account.setRole(UserRole.SUPER_ADMIN);
        account.setActive(true);
        when(users.findByUsername("admin")).thenReturn(Optional.of(account));
        when(passwords.matches("password", "hashed")).thenReturn(true);

        var service = new AuthService(clock, users, passwords, sessions);
        var defaultReq = new LoginRequest("admin", "password", false);
        var defaultRes = service.login(defaultReq);

        var captor = ArgumentCaptor.forClass(AdminSession.class);
        verify(sessions, times(1)).save(captor.capture());
        assertEquals(clock.instant().plusSeconds(28800), captor.getValue().getExpiresAt());
        assertEquals(Tokens.hash(defaultRes.getToken()), captor.getValue().getTokenHash());
        assertNotEquals(defaultRes.getToken(), captor.getValue().getTokenHash());
        assertEquals("SUPER_ADMIN", defaultRes.getRole());

        var rememberReq = new LoginRequest("admin", "password", true);
        service.login(rememberReq);
        verify(sessions, times(2)).save(captor.capture());
        assertEquals(clock.instant().plusSeconds(30L * 24 * 3600), captor.getValue().getExpiresAt());
    }

    @Test
    void exactExpiryBoundaryRejectsButFutureSessionAuthenticatesWithCurrentUserRole() throws Exception {
        var sessions = mock(AdminSessionRepository.class);
        var users = mock(UserRepository.class);
        var account = new User();
        account.setUsername("admin");
        account.setRole(UserRole.ADMIN);
        account.setActive(true);
        when(users.findByUsername("admin")).thenReturn(Optional.of(account));

        var session = new AdminSession();
        session.setUsername("admin");
        session.setExpiresAt(clock.instant());
        when(sessions.findById(Tokens.hash("token"))).thenReturn(Optional.of(session));

        var request = new MockHttpServletRequest();
        request.addHeader("Authorization", "Bearer token");
        var filter = new AdminTokenFilter(sessions, users, clock);
        filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());
        assertNull(SecurityContextHolder.getContext().getAuthentication());

        session.setExpiresAt(clock.instant().plusNanos(1));
        filter.doFilter(new MockHttpServletRequest() {{
            addHeader("Authorization", "Bearer token");
        }}, new MockHttpServletResponse(), new MockFilterChain());
        assertEquals("admin", SecurityContextHolder.getContext().getAuthentication().getName());
        assertTrue(SecurityContextHolder.getContext().getAuthentication().getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN")));

        // Deactivated user is immediately rejected even with an unexpired session
        SecurityContextHolder.clearContext();
        account.setActive(false);
        filter.doFilter(new MockHttpServletRequest() {{
            addHeader("Authorization", "Bearer token");
        }}, new MockHttpServletResponse(), new MockFilterChain());
        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }
}
