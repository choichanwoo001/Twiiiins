package com.twiiiins.newsletter;

import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import org.springframework.data.domain.Pageable;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;

public interface DeliveryRepository extends JpaRepository<Delivery, Long> {
    @Modifying
    @Query("delete from Delivery d where d.kind = 'CONFIRM' and d.subscriberId in :ids")
    void deleteConfirmations(List<Long> ids);

    @Modifying
    @Query("update Delivery d set d.status = 'SKIPPED', d.finishedAt = :now where d.status = 'WAITING' and d.subscriberId in :ids")
    void skipWaiting(List<Long> ids, Instant now);

    @Query("""
        select d from Delivery d where d.finishedAt < :cutoff
          and d.status in ('ACCEPTED','FAILED','UNKNOWN','SKIPPED') order by d.finishedAt, d.id
        """)
    List<Delivery> expired(Instant cutoff, Pageable page);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select d from Delivery d where d.status = 'WAITING' and d.nextAttempt <= :now order by case when d.kind = 'CONFIRM' then 0 else 1 end, d.id")
    List<Delivery> next(@Param("now") Instant now, Pageable page);
    long countByAttemptedAtGreaterThanEqual(Instant since);
    List<Delivery> findByMailingIdOrderByIdAsc(Long id);
    List<Delivery> findByStatus(String status);
    List<Delivery> findBySubscriberIdAndStatus(Long subscriberId, String status);
    @Query("""
        select count(d) from Delivery d
        where d.mailingId = :mailingId and d.id <> :deliveryId
          and d.status in ('ACCEPTED', 'SENDING', 'UNKNOWN')
          and lower(d.email) like '%@gmail.com'
          and replace(lower(d.email), '.', '') = :mailbox
        """)
    long countOtherSentToGmail(@Param("mailingId") Long mailingId, @Param("deliveryId") Long deliveryId,
                               @Param("mailbox") String mailbox);
}
