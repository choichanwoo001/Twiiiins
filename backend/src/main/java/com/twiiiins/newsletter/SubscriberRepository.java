package com.twiiiins.newsletter;

import org.springframework.data.jpa.repository.*;
import jakarta.persistence.LockModeType;
import java.util.*;

public interface SubscriberRepository extends JpaRepository<Subscriber, Long> {
    @Query("""
        select s from Subscriber s
        where (s.status = 'PENDING' and s.updatedAt < :pending)
           or (s.status in ('UNSUBSCRIBED','EXCLUDED') and s.updatedAt < :removed)
        order by s.id
        """)
    List<Subscriber> expired(java.time.Instant pending, java.time.Instant removed,
                             org.springframework.data.domain.Pageable page);
    List<Subscriber> findByConfirmationExpiresBeforeOrderById(java.time.Instant now, org.springframework.data.domain.Pageable page);
    Optional<Subscriber> findByEmail(String email);
    Optional<Subscriber> findByEmailKey(String emailKey);
    List<Subscriber> findByEmailKeyIsNullOrderById();
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from Subscriber s where s.id = :id")
    Optional<Subscriber> lockById(@org.springframework.data.repository.query.Param("id") Long id);
    Optional<Subscriber> findByConfirmationHash(String hash);
    List<Subscriber> findByStatus(String status);
}
