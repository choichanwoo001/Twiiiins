package com.twiiiins.booking.google;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import java.util.List;

interface GoogleCalendarLinks extends JpaRepository<GoogleCalendarLink, Long> {
    boolean existsBySubjectHashAndUserIdNot(String subjectHash, Long userId);

    @Query("select g.userId from GoogleCalendarLink g, User u where u.id = g.userId " +
            "and u.active = true and g.encryptedToken is not null")
    List<Long> activeIds();
}
