package com.twiiiins.newsletter;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.Instant;
public interface MailAttemptRepository extends JpaRepository<MailAttempt, Long> {
    long countByAttemptedAtGreaterThanEqual(Instant since);
    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.data.jpa.repository.Query("delete from MailAttempt a where a.attemptedAt < :before")
    void deleteByAttemptedAtBefore(Instant before);
}
