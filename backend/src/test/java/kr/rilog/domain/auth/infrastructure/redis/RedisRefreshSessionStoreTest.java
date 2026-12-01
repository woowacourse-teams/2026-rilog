package kr.rilog.domain.auth.infrastructure.redis;

import kr.rilog.domain.auth.entity.RefreshSession;
import kr.rilog.global.exception.GlobalExceptionInformation;
import kr.rilog.global.exception.RilogInfrastructureException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class RedisRefreshSessionStoreTest {

    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-08-13T00:00:00Z"), ZoneOffset.UTC);

    @Mock
    private StringRedisTemplate redisTemplate;

    @Mock
    private ValueOperations<String, String> valueOperations;

    @Test
    @DisplayName("Refresh Session 저장 시 token hash key와 TTL을 사용한다")
    void saveStoresSessionByTokenHashWithTtl() {
        // given
        when(redisTemplate.opsForValue()).thenReturn(valueOperations);
        RedisRefreshSessionStore store = new RedisRefreshSessionStore(redisTemplate, CLOCK);
        RefreshSession session = RefreshSession.create(
                1L,
                "hashed-refresh-token",
                LocalDateTime.of(2026, 8, 27, 0, 0)
        );
        // when
        store.save(session);

        // then
        verify(valueOperations).set(
                "refresh:hashed-refresh-token",
                "1|2026-08-27T00:00:00",
                Duration.ofDays(14)
        );
    }

    @Test
    @DisplayName("이미 만료된 세션은 Redis에 저장하지 않는다")
    void saveSkipsExpiredSession() {
        RedisRefreshSessionStore store = new RedisRefreshSessionStore(redisTemplate, CLOCK);
        RefreshSession session = RefreshSession.create(1L, "hash", LocalDateTime.now(CLOCK));

        store.save(session);

        verifyNoInteractions(redisTemplate);
    }

    @Test
    @DisplayName("Refresh Session 소비는 Redis GETDEL로 조회와 삭제를 원자적으로 처리한다")
    void consumeUsesGetAndDeleteAtomically() {
        // given
        when(redisTemplate.opsForValue()).thenReturn(valueOperations);
        when(valueOperations.getAndDelete("refresh:hashed-refresh-token"))
                .thenReturn("1|2026-08-27T00:00:00");
        RedisRefreshSessionStore store = new RedisRefreshSessionStore(redisTemplate, CLOCK);

        // when
        Optional<RefreshSession> session = store.consume("hashed-refresh-token");

        // then
        assertThat(session).isPresent();
        assertThat(session.get().getUserId()).isEqualTo(1L);
        assertThat(session.get().getTokenHash()).isEqualTo("hashed-refresh-token");
        assertThat(session.get().getExpiresAt()).isEqualTo(LocalDateTime.of(2026, 8, 27, 0, 0));
        verify(valueOperations).getAndDelete("refresh:hashed-refresh-token");
        verify(valueOperations, never()).get("refresh:hashed-refresh-token");
        verify(redisTemplate, never()).delete("refresh:hashed-refresh-token");
    }

    @Test
    @DisplayName("Refresh Session 폐기는 Redis key를 삭제한다")
    void revokeDeletesRefreshSessionKey() {
        // given
        RedisRefreshSessionStore store = new RedisRefreshSessionStore(redisTemplate, CLOCK);

        // when
        store.revoke("hashed-refresh-token");

        // then
        verify(redisTemplate).delete("refresh:hashed-refresh-token");
    }

    @Test
    @DisplayName("Redis 세션 폐기 실패는 작업 문맥과 원인 예외를 보존하되 token hash를 메시지에 담지 않는다.")
    void revokeFailurePreservesOperationContextAndCause() {
        // given
        RedisConnectionFailureException failure =
                new RedisConnectionFailureException("redis failed token=hashed-refresh-token");
        doThrow(failure).when(redisTemplate).delete(anyString());
        RedisRefreshSessionStore store = new RedisRefreshSessionStore(redisTemplate, CLOCK);

        // when - then
        assertThatThrownBy(() -> store.revoke("hashed-refresh-token"))
                .isInstanceOf(RilogInfrastructureException.class)
                .hasMessage("Redis refresh session revoke failed")
                .hasMessageNotContaining("hashed-refresh-token")
                .hasCause(failure)
                .extracting("errorInformation")
                .isEqualTo(GlobalExceptionInformation.INTERNAL_SERVER_ERROR);
    }

    @Test
    @DisplayName("Redis 세션 폐기 중 데이터 접근 예외가 아닌 런타임 예외는 인프라 예외로 감싸지 않는다.")
    void revokeFailureDoesNotWrapNonDataAccessException() {
        // given
        IllegalArgumentException failure = new IllegalArgumentException("invalid argument");
        doThrow(failure).when(redisTemplate).delete(anyString());
        RedisRefreshSessionStore store = new RedisRefreshSessionStore(redisTemplate, CLOCK);

        // when - then
        assertThatThrownBy(() -> store.revoke("hashed-refresh-token"))
                .isInstanceOf(IllegalArgumentException.class)
                .isSameAs(failure);
    }
}
