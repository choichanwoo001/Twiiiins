package com.twiiiins.newsletter;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
public interface MailingRepository extends JpaRepository<Mailing, Long> {
    List<Mailing> findAllByNewsId(Long newsId);
    boolean existsByNewsId(Long newsId);
}
