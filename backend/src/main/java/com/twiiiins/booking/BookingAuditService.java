package com.twiiiins.booking;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.twiiiins.security.AuthSessionContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class BookingAuditService {

    private final BookingAuditLogRepository repository;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public record ActorPair(String actorUsername, String effectiveUsername) {}

    public static ActorPair resolveActors(Authentication auth) {
        if (auth == null) {
            return new ActorPair("system", "system");
        }
        if (auth.getDetails() instanceof AuthSessionContext ctx) {
            return new ActorPair(ctx.actorUsername(), ctx.effectiveUsername());
        }
        String name = auth.getName() != null ? auth.getName() : "system";
        return new ActorPair(name, name);
    }

    @Transactional
    public BookingAuditLog record(Authentication auth, String action, String entityType, String entityId, Object beforeObj, Object afterObj) {
        ActorPair actors = resolveActors(auth);
        return recordExplicit(actors.actorUsername(), actors.effectiveUsername(), action, entityType, entityId, beforeObj, afterObj);
    }

    @Transactional
    public BookingAuditLog recordExplicit(String actorUsername, String effectiveUsername, String action, String entityType, String entityId, Object beforeObj, Object afterObj) {
        BookingAuditLog entry = new BookingAuditLog();
        entry.setOccurredAt(clock.instant());
        entry.setActorUsername(actorUsername);
        entry.setEffectiveUsername(effectiveUsername);
        entry.setAction(action);
        entry.setEntityType(entityType);
        entry.setEntityId(entityId);
        entry.setBeforeJson(toJson(beforeObj));
        entry.setAfterJson(toJson(afterObj));
        return repository.save(entry);
    }

    @Transactional(readOnly = true)
    public List<BookingAuditLog> listRecent(int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 500));
        Page<BookingAuditLog> page = repository.findAllByOrderByOccurredAtDescIdDesc(PageRequest.of(0, safeLimit));
        return page.getContent();
    }

    private String toJson(Object value) {
        if (value == null) return null;
        if (value instanceof String s) return s;
        try {
            return objectMapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            log.warn("Failed to serialize audit payload: {}", e.getMessage());
            return String.valueOf(value);
        }
    }
}
