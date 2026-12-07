package kr.rilog.domain.auth.infrastructure.mysql;

import kr.rilog.domain.auth.application.oauth.model.OAuthLoginAttempt;
import kr.rilog.domain.auth.application.oauth.model.SocialLoginProvider;
import kr.rilog.domain.auth.application.port.oauth.OAuthLoginAttemptStore;
import kr.rilog.global.exception.RilogInfrastructureException;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.Optional;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import static kr.rilog.global.exception.GlobalExceptionInformation.INTERNAL_SERVER_ERROR;

@Repository
@RequiredArgsConstructor
public class MysqlOAuthLoginAttemptStore implements OAuthLoginAttemptStore {

    private static final int CLEANUP_BATCH_SIZE = 1_000;

    private final JdbcTemplate jdbcTemplate;
    private final Clock clock;

    @Override
    public void save(SocialLoginProvider provider, OAuthLoginAttempt attempt, Duration ttl) {
        LocalDateTime expiresAt = LocalDateTime.now(clock).plus(ttl).truncatedTo(ChronoUnit.MICROS);
        execute("save", () -> jdbcTemplate.update("""
                INSERT INTO oauth_login_attempt (provider, state_hash, redirect_url, expires_at)
                VALUES (?, ?, ?, ?)
                """, provider.name(), hashState(attempt.state()), attempt.redirectUrl(), expiresAt));
    }

    @Override
    @Transactional
    public Optional<OAuthLoginAttempt> consume(SocialLoginProvider provider, String state) {
        String stateHash = hashState(state);
        return execute("consume", () -> {
            Optional<StoredAttempt> attempt = jdbcTemplate.query("""
                    SELECT redirect_url, expires_at FROM oauth_login_attempt
                    WHERE provider = ? AND state_hash = ? AND expires_at > ?
                    FOR UPDATE
                    """, (row, rowNumber) -> new StoredAttempt(
                    row.getString("redirect_url"), row.getObject("expires_at", LocalDateTime.class)
            ), provider.name(), stateHash, currentTime()).stream().findFirst()
                    // 행 잠금을 기다리는 동안 state가 만료될 수 있다.
                    .filter(stored -> stored.expiresAt().isAfter(currentTime()));

            if (attempt.isPresent()) {
                jdbcTemplate.update("""
                        DELETE FROM oauth_login_attempt WHERE provider = ? AND state_hash = ?
                        """, provider.name(), stateHash);
            }
            return attempt.map(stored -> new OAuthLoginAttempt(state, stored.redirectUrl()));
        });
    }

    @Scheduled(fixedDelay = 1, initialDelay = 1, timeUnit = TimeUnit.MINUTES)
    public void deleteExpiredAttempts() {
        execute("cleanup", () -> jdbcTemplate.update("""
                DELETE FROM oauth_login_attempt WHERE expires_at <= ? LIMIT ?
                """, currentTime(), CLEANUP_BATCH_SIZE));
    }

    private LocalDateTime currentTime() {
        return LocalDateTime.now(clock).truncatedTo(ChronoUnit.MICROS);
    }

    private static String hashState(String state) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(state.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }

    private <T> T execute(String operation, Supplier<T> action) {
        try {
            return action.get();
        } catch (DataAccessException exception) {
            throw new RilogInfrastructureException(
                    INTERNAL_SERVER_ERROR, "MySQL OAuth login attempt " + operation + " failed", exception
            );
        }
    }

    private record StoredAttempt(String redirectUrl, LocalDateTime expiresAt) {
    }
}
