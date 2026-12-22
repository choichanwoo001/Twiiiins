package com.twiiiins.booking;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface BookingNotificationRepository extends JpaRepository<BookingNotification, Long> {
    List<BookingNotification> findTop30ByRecipientIdOrderByIdDesc(Long recipientId);
    long countByRecipientIdAndSeenFalse(Long recipientId);

    @Modifying(clearAutomatically = true)
    @Query("update BookingNotification n set n.seen = true where n.recipientId = :recipient "
            + "and n.seen = false and (n.id = :id or (:all = true and n.id <= :id))")
    int markSeen(Long recipient, long id, boolean all);
}
