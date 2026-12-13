package com.twiiiins.config;

import com.twiiiins.security.AdminTokenFilter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

@Configuration
@EnableWebSecurity
public class SecurityConfig {
    @Bean
    public org.springframework.boot.web.servlet.FilterRegistrationBean<AdminTokenFilter> tokenFilterRegistration(AdminTokenFilter filter) {
        var registration = new org.springframework.boot.web.servlet.FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }

    @Value("${CORS_ORIGINS:http://localhost:5173,https://twiiiins.com,https://www.twiiiins.com}")
    private String corsOrigins;

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        List<String> allowedOrigins = Arrays.stream(corsOrigins.split(","))
                .map(String::trim)
                .filter(origin -> !origin.isEmpty())
                .toList();
        configuration.setAllowedOrigins(allowedOrigins);
        configuration.setAllowedMethods(Arrays.asList("GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"));
        configuration.setAllowedHeaders(Arrays.asList("*"));
        configuration.setAllowCredentials(true);
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", configuration);
        return source;
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http, AdminTokenFilter tokenFilter) throws Exception {
        http
            .csrf(csrf -> csrf.disable())
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .addFilterBefore(tokenFilter, UsernamePasswordAuthenticationFilter.class)
            .exceptionHandling(e -> e.authenticationEntryPoint((req, res, ex) -> res.sendError(401))
                .accessDeniedHandler((req, res, ex) -> res.sendError(403)))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                .requestMatchers("/api/auth/login", "/api/newsletter/**").permitAll()
                .requestMatchers("/api/auth/users/**").hasRole("SUPER_ADMIN")
                .requestMatchers("/api/auth/impersonate").hasRole("SUPER_ADMIN")
                .requestMatchers("/api/auth/impersonate/exit").authenticated()
                .requestMatchers("/api/auth/me", "/api/auth/logout", "/api/auth/change-password").authenticated()
                // Booking HQ private routes MUST be declared BEFORE public GET /api/**
                .requestMatchers("/api/booking/restore", "/api/booking/restore/**").hasRole("SUPER_ADMIN")
                .requestMatchers(
                    "/api/booking/wishes/**",
                    "/api/booking/leads/**",
                    "/api/booking/venues/**",
                    "/api/booking/contacts/**",
                    "/api/booking/audit-logs/**",
                    "/api/booking/export/**"
                ).hasAnyRole("SUPER_ADMIN", "ADMIN")
                .requestMatchers("/api/booking/**").hasAnyRole("SUPER_ADMIN", "ADMIN", "BOOKING")
                .requestMatchers("/api/admin/**").hasAnyRole("SUPER_ADMIN", "ADMIN")
                .requestMatchers(HttpMethod.GET, "/api/**").permitAll()
                .requestMatchers("/api/**").hasAnyRole("SUPER_ADMIN", "ADMIN")
                .anyRequest().permitAll()
            );

        return http.build();
    }
}
