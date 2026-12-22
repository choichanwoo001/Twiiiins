package com.twiiiins.repository;

import com.twiiiins.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

@Repository
public interface UserRepository extends JpaRepository<User, Long> {
    @Query("select u.id from User u where u.active = true "
            + "and u.username <> :author and u.username <> :actor")
    List<Long> findOtherActiveIds(String author, String actor);

    Optional<User> findByUsername(String username);
}

