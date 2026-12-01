package kr.rilog.domain.auth.application.token.refresh;

import kr.rilog.domain.auth.exception.AuthException;
import kr.rilog.domain.auth.infrastructure.crypto.SecureRandomRefreshTokenGenerator;
import kr.rilog.domain.auth.infrastructure.jwt.JwtAccessTokenProvider;
import kr.rilog.domain.auth.infrastructure.mysql.MysqlRefreshSessionStore;
import kr.rilog.domain.user.entity.User;
import kr.rilog.domain.user.repository.UserRepository;
import kr.rilog.global.exception.RilogInfrastructureException;
import kr.rilog.support.ServiceSupport;
import kr.rilog.support.fixure.UserFixture;
import kr.rilog.support.testdouble.MutableClock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static kr.rilog.domain.auth.exception.AuthErrorInformation.ACCESS_TOKEN_CONFIGURATION_INVALID;
import static kr.rilog.domain.auth.exception.AuthErrorInformation.INVALID_REFRESH_TOKEN;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;

@TestPropertySource(properties = {
        "auth.refresh-token.store=mysql",
        "spring.datasource.url=jdbc:h2:mem:rilog-refresh-session;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1"
})
class RefreshSessionIntegrationTest extends ServiceSupport {

    private static final Instant ISSUED_AT = Instant.parse("2026-01-02T03:04:05Z");

    @Autowired
    private RefreshTokenProvider tokenProvider;

    @Autowired
    private RefreshTokenRotationService rotationService;

    @Autowired
    private RefreshTokenLogoutService logoutService;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private MysqlRefreshSessionStore sessionStore;

    @Autowired
    private MutableClock clock;

    @MockitoSpyBean
    private SecureRandomRefreshTokenGenerator tokenGenerator;

    @MockitoSpyBean
    private JwtAccessTokenProvider accessTokenProvider;

    @BeforeEach
    void clearRefreshSessions() {
        jdbcTemplate.update("DELETE FROM refresh_session");
        clock.fix(ISSUED_AT);
    }

    @Test
    @DisplayName("동일한 리프레시 토큰으로 동시에 갱신해도 하나의 세션만 발급한다.")
    void concurrentRefreshSucceedsOnlyOnce() throws Exception {
        RefreshToken token = tokenProvider.issue(completedUser());
        CyclicBarrier start = new CyclicBarrier(2);

        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(() -> tryRotate(start, token));
            var second = executor.submit(() -> tryRotate(start, token));

            assertThat(new Boolean[]{first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS)})
                    .containsExactlyInAnyOrder(true, false);
        }
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM refresh_session", Integer.class))
                .isEqualTo(1);
    }

    @Test
    @DisplayName("신규 세션 저장이 실패하면 기존 토큰으로 다시 갱신할 수 있다.")
    void failedInsertRollsBackConsumption() {
        User user = completedUser();
        RefreshToken original = tokenProvider.issue(user);
        RefreshToken existing = tokenProvider.issue(user);
        doReturn(existing).doCallRealMethod().when(tokenGenerator).generate();

        assertThatThrownBy(() -> rotationService.rotate(original))
                .isInstanceOf(RilogInfrastructureException.class);
        assertThat(rotationService.rotate(original).refreshToken()).isNotEqualTo(original);
    }

    @Test
    @DisplayName("액세스 토큰 발급 실패 후에도 기존 리프레시 토큰으로 다시 갱신할 수 있다.")
    void accessTokenIssueFailureRollsBackConsumption() {
        User user = completedUser();
        RefreshToken original = tokenProvider.issue(user);
        doThrow(new AuthException(ACCESS_TOKEN_CONFIGURATION_INVALID)).doCallRealMethod()
                .when(accessTokenProvider).issue(user.getId(), user.getGlobalRole(), user.getSlug());

        assertThatThrownBy(() -> rotationService.rotate(original))
                .isInstanceOfSatisfying(AuthException.class, exception ->
                        assertThat(exception.getErrorInformation()).isEqualTo(ACCESS_TOKEN_CONFIGURATION_INVALID));
        assertThat(rotationService.rotate(original).refreshToken()).isNotEqualTo(original);
    }

    @Test
    @DisplayName("갱신할 수 없는 사용자의 토큰은 거절하고 폐기한다.")
    void invalidAccountDoesNotRestoreConsumedSession() {
        User pending = userRepository.save(UserFixture.pending());
        RefreshToken token = tokenProvider.issue(pending);

        assertInvalid(token);

        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM refresh_session", Integer.class))
                .isZero();
    }

    @Test
    @DisplayName("만료 시각에 도달한 토큰은 정리 작업 전에도 거절한다.")
    void expiredTokenIsRejected() {
        RefreshToken token = tokenProvider.issue(completedUser());
        clock.fix(ISSUED_AT.plus(14, ChronoUnit.DAYS));

        assertInvalid(token);
    }

    @Test
    @DisplayName("만료 시각 직전까지 갱신할 수 있다.")
    void tokenRemainsValidImmediatelyBeforeExpiry() {
        RefreshToken token = tokenProvider.issue(completedUser());
        clock.fix(ISSUED_AT.plus(14, ChronoUnit.DAYS).minusNanos(1));

        assertThat(rotationService.rotate(token).refreshToken()).isNotEqualTo(token);
    }

    @Test
    @DisplayName("로그아웃한 토큰으로 다시 갱신할 수 없다.")
    void revokedTokenIsRejected() {
        RefreshToken token = tokenProvider.issue(completedUser());

        logoutService.logout(token);
        logoutService.logout(token);

        assertInvalid(token);
    }

    @Test
    @DisplayName("만료 정리는 만료 시각에 도달한 세션만 삭제한다.")
    void cleanupDeletesOnlyExpiredSessions() {
        User user = completedUser();
        tokenProvider.issue(user);
        clock.fix(ISSUED_AT.plus(1, ChronoUnit.DAYS));
        RefreshToken active = tokenProvider.issue(user);
        clock.fix(ISSUED_AT.plus(14, ChronoUnit.DAYS));

        sessionStore.deleteExpiredSessions();

        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM refresh_session", Integer.class))
                .isEqualTo(1);
        assertThat(rotationService.rotate(active).refreshToken()).isNotEqualTo(active);
    }

    private boolean tryRotate(CyclicBarrier start, RefreshToken token) throws Exception {
        start.await(5, TimeUnit.SECONDS);
        try {
            rotationService.rotate(token);
            return true;
        } catch (AuthException exception) {
            assertThat(exception.getErrorInformation()).isEqualTo(INVALID_REFRESH_TOKEN);
            return false;
        }
    }

    private User completedUser() {
        return userRepository.save(UserFixture.completedWithNicknameAndSlug("리로그", "rilog"));
    }

    private void assertInvalid(RefreshToken token) {
        assertThatThrownBy(() -> rotationService.rotate(token))
                .isInstanceOfSatisfying(AuthException.class, exception ->
                        assertThat(exception.getErrorInformation()).isEqualTo(INVALID_REFRESH_TOKEN));
    }
}
