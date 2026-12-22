package com.twiiiins.security;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AdminSessionRepository extends JpaRepository<AdminSession, String> {
    @Modifying
    @Query("delete from AdminSession s where s.expiresAt < :now")
    void deleteExpired(@Param("now") java.time.Instant now);

    @Modifying
    @Query("delete from AdminSession s where s.username = :username or s.impersonatedUsername = :username")
    void deleteAllByUsernameOrImpersonated(@Param("username") String username);
}
