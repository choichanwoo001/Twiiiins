package com.twiiiins.security;

import com.twiiiins.entity.User;
import com.twiiiins.entity.UserRole;
import com.twiiiins.repository.UserRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Clock;
import java.util.List;

@Component
public class AdminTokenFilter extends OncePerRequestFilter {
    private final AdminSessionRepository sessions;
    private final UserRepository users;
    private final Clock clock;

    public AdminTokenFilter(AdminSessionRepository sessions, UserRepository users, Clock clock) {
        this.sessions = sessions;
        this.users = users;
        this.clock = clock;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            String tokenHash = Tokens.hash(header.substring(7));
            sessions.findById(tokenHash)
                    .filter(s -> s.getExpiresAt().isAfter(clock.instant()))
                    .ifPresent(session -> authenticateSession(session));
        }
        chain.doFilter(request, response);
    }

    private void authenticateSession(AdminSession session) {
        User actor = users.findByUsername(session.getUsername()).orElse(null);
        if (actor == null || !actor.isActive()) {
            return;
        }
        User effectiveUser = actor;
        boolean impersonating = false;
        if (session.isImpersonating()) {
            if (!actor.getRole().isSuperAdmin()) {
                return;
            }
            User target = users.findByUsername(session.getImpersonatedUsername()).orElse(null);
            if (target == null || !target.isActive()) {
                return;
            }
            effectiveUser = target;
            impersonating = true;
        }

        UserRole effectiveRole = effectiveUser.getRole() != null ? effectiveUser.getRole() : UserRole.ADMIN;
        List<SimpleGrantedAuthority> authorities = authoritiesFor(effectiveRole);
        var auth = new UsernamePasswordAuthenticationToken(effectiveUser.getUsername(), null, authorities);
        auth.setDetails(new AuthSessionContext(
                session.getTokenHash(),
                actor.getUsername(),
                effectiveUser.getUsername(),
                effectiveRole,
                impersonating
        ));
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    public static List<SimpleGrantedAuthority> authoritiesFor(UserRole role) {
        return switch (role) {
            case SUPER_ADMIN -> List.of(
                    new SimpleGrantedAuthority("ROLE_SUPER_ADMIN"),
                    new SimpleGrantedAuthority("ROLE_ADMIN"),
                    new SimpleGrantedAuthority("ROLE_BOOKING")
            );
            case ADMIN -> List.of(
                    new SimpleGrantedAuthority("ROLE_ADMIN"),
                    new SimpleGrantedAuthority("ROLE_BOOKING")
            );
            case BOOKING -> List.of(
                    new SimpleGrantedAuthority("ROLE_BOOKING")
            );
        };
    }
}
