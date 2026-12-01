package kr.rilog.domain.auth.infrastructure.mysql;

import kr.rilog.domain.auth.application.port.token.RefreshSessionStore;
import kr.rilog.domain.auth.entity.RefreshSession;
import kr.rilog.global.exception.RilogInfrastructureException;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import static kr.rilog.global.exception.GlobalExceptionInformation.INTERNAL_SERVER_ERROR;

@Repository
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "auth.refresh-token", name = "store", havingValue = "mysql")
public class MysqlRefreshSessionStore implements RefreshSessionStore {

    private static final int CLEANUP_BATCH_SIZE = 1_000;
    private static final String DELETE_BY_HASH = "DELETE FROM refresh_session WHERE token_hash = ?";

    private final JdbcTemplate jdbcTemplate;
    private final Clock clock;

    @Override
    public void save(RefreshSession session) {
        LocalDateTime expiresAt = session.getExpiresAt().truncatedTo(ChronoUnit.MICROS);
        execute("save", () -> jdbcTemplate.update("""
                INSERT INTO refresh_session (token_hash, user_id, expires_at) VALUES (?, ?, ?)
                """, session.getTokenHash(), session.getUserId(), expiresAt));
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<RefreshSession> consume(String tokenHash) {
        return execute("consume", () -> {
            var sessions = jdbcTemplate.query("""
                    SELECT user_id, expires_at FROM refresh_session
                    WHERE token_hash = ? AND expires_at > ?
                    FOR UPDATE
                    """, (row, rowNumber) -> RefreshSession.create(
                    row.getLong("user_id"), tokenHash, row.getObject("expires_at", LocalDateTime.class)
            ), tokenHash, currentTime());

            Optional<RefreshSession> session = sessions.stream().findFirst();
            if (session.isPresent()) {
                jdbcTemplate.update(DELETE_BY_HASH, tokenHash);
            }
            return session;
        });
    }

    @Override
    public void revoke(String tokenHash) {
        execute("revoke", () -> jdbcTemplate.update(DELETE_BY_HASH, tokenHash));
    }

    @Scheduled(fixedDelay = 1, initialDelay = 1, timeUnit = TimeUnit.MINUTES)
    public void deleteExpiredSessions() {
        execute("cleanup", () -> jdbcTemplate.update("""
                DELETE FROM refresh_session WHERE expires_at <= ? LIMIT ?
                """, currentTime(), CLEANUP_BATCH_SIZE));
    }

    private LocalDateTime currentTime() {
        return LocalDateTime.now(clock).truncatedTo(ChronoUnit.MICROS);
    }

    private <T> T execute(String operation, Supplier<T> action) {
        try {
            return action.get();
        } catch (DataAccessException exception) {
            throw new RilogInfrastructureException(
                    INTERNAL_SERVER_ERROR, "MySQL refresh session " + operation + " failed", exception
            );
        }
    }
}
