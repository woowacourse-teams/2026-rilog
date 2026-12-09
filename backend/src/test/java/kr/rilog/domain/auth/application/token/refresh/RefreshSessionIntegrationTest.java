package kr.rilog.domain.auth.application.token.refresh;

import kr.rilog.domain.auth.application.port.token.AccessTokenProvider;
import kr.rilog.domain.auth.application.port.token.RefreshTokenHasher;
import kr.rilog.domain.auth.application.token.AuthTokenPairIssuer;
import kr.rilog.domain.auth.config.RefreshTokenProperties;
import kr.rilog.domain.auth.exception.AuthException;
import kr.rilog.domain.auth.infrastructure.mysql.MysqlOAuthLoginAttemptStore;
import kr.rilog.domain.auth.infrastructure.mysql.MysqlRefreshSessionStore;
import kr.rilog.domain.auth.scheduler.AuthSessionCleanupScheduler;
import kr.rilog.domain.user.entity.User;
import kr.rilog.domain.user.repository.UserRepository;
import kr.rilog.global.exception.RilogInfrastructureException;
import kr.rilog.support.ServiceSupport;
import kr.rilog.support.fixure.UserFixture;
import kr.rilog.support.testdouble.MutableClock;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static kr.rilog.domain.auth.exception.AuthErrorInformation.ACCESS_TOKEN_CONFIGURATION_INVALID;
import static kr.rilog.domain.auth.exception.AuthErrorInformation.INVALID_REFRESH_TOKEN;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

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
    private MysqlOAuthLoginAttemptStore oauthLoginAttemptStore;

    @Autowired
    private MutableClock clock;

    @Autowired
    private RefreshTokenHasher tokenHasher;

    @Autowired
    private RefreshTokenProperties tokenProperties;

    @Autowired
    private AccessTokenProvider accessTokenProvider;

    @Autowired
    private ApplicationContext applicationContext;

    @BeforeEach
    void fixClock() {
        clock.fix(ISSUED_AT);
    }

    @AfterEach
    void clearRefreshSessions() {
        jdbcTemplate.update("DELETE FROM refresh_session");
    }

    @Test
    @Tag("mysql")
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
        RefreshTokenProvider duplicateTokenProvider = new RefreshTokenProvider(
                () -> existing, tokenHasher, sessionStore, tokenProperties, clock);
        RefreshTokenRotationService failingRotation = rotationWithIssuer(
                new AuthTokenPairIssuer(accessTokenProvider, duplicateTokenProvider));

        assertThatThrownBy(() -> failingRotation.rotate(original))
                .isInstanceOf(RilogInfrastructureException.class);
        assertThat(rotationService.rotate(original).refreshToken()).isNotEqualTo(original);
    }

    @Test
    @DisplayName("액세스 토큰 발급 실패 후에도 기존 리프레시 토큰으로 다시 갱신할 수 있다.")
    void accessTokenIssueFailureRollsBackConsumption() {
        User user = completedUser();
        RefreshToken original = tokenProvider.issue(user);
        AccessTokenProvider failingProvider = mock(AccessTokenProvider.class);
        when(failingProvider.issue(user.getId(), user.getGlobalRole(), user.getSlug()))
                .thenThrow(new AuthException(ACCESS_TOKEN_CONFIGURATION_INVALID));
        RefreshTokenRotationService failingRotation = rotationWithIssuer(
                new AuthTokenPairIssuer(failingProvider, tokenProvider));

        assertThatThrownBy(() -> failingRotation.rotate(original))
                .isInstanceOf(AuthException.class)
                .extracting("errorInformation")
                .isEqualTo(ACCESS_TOKEN_CONFIGURATION_INVALID);
        assertThat(rotationService.rotate(original).refreshToken()).isNotEqualTo(original);
    }

    @Test
    @DisplayName("갱신할 수 없는 사용자의 토큰은 거절하고 폐기한다.")
    void invalidAccountDoesNotRestoreConsumedSession() {
        User pending = userRepository.save(UserFixture.pending());
        RefreshToken token = tokenProvider.issue(pending);

        assertThatThrownBy(() -> rotationService.rotate(token))
                .isInstanceOf(AuthException.class)
                .extracting("errorInformation")
                .isEqualTo(INVALID_REFRESH_TOKEN);

        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM refresh_session", Integer.class))
                .isZero();
    }

    @Test
    @DisplayName("만료 시각에 도달한 토큰은 정리 작업 전에도 거절한다.")
    void expiredTokenIsRejected() {
        RefreshToken token = tokenProvider.issue(completedUser());
        clock.fix(ISSUED_AT.plus(14, ChronoUnit.DAYS));

        assertThatThrownBy(() -> rotationService.rotate(token))
                .isInstanceOf(AuthException.class)
                .extracting("errorInformation")
                .isEqualTo(INVALID_REFRESH_TOKEN);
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

        assertThatThrownBy(() -> rotationService.rotate(token))
                .isInstanceOf(AuthException.class)
                .extracting("errorInformation")
                .isEqualTo(INVALID_REFRESH_TOKEN);
    }

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    @DisplayName("정리 작업은 만료된 세션만 삭제하고 삭제 건수를 기록한다.")
    void cleanupDeletesOnlyExpiredSessions(CapturedOutput output) {
        User user = completedUser();
        tokenProvider.issue(user);
        tokenProvider.issue(user);
        clock.fix(ISSUED_AT.plus(1, ChronoUnit.DAYS));
        RefreshToken active = tokenProvider.issue(user);
        clock.fix(ISSUED_AT.plus(14, ChronoUnit.DAYS));

        new AuthSessionCleanupScheduler(sessionStore, oauthLoginAttemptStore).cleanupRefreshSessions();

        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM refresh_session", Integer.class))
                .isEqualTo(1);
        assertThat(output.getAll()).contains("table=refresh_session, deletedCount=2");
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

    private RefreshTokenRotationService rotationWithIssuer(AuthTokenPairIssuer issuer) {
        RefreshTokenRotationService service = new RefreshTokenRotationService(
                tokenHasher, sessionStore, userRepository, issuer, clock);
        // 공유 빈을 교체하지 않고 테스트 인스턴스에도 운영과 같은 트랜잭션 프록시를 적용한다.
        return (RefreshTokenRotationService) applicationContext.getAutowireCapableBeanFactory()
                .initializeBean(service, "refreshRotationWithTestIssuer");
    }

    private User completedUser() {
        return userRepository.save(UserFixture.completedWithNicknameAndSlug("리로그", "rilog"));
    }
}
