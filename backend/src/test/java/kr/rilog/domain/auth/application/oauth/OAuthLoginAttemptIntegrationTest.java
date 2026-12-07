package kr.rilog.domain.auth.application.oauth;

import kr.rilog.domain.auth.application.oauth.model.OAuthAccessToken;
import kr.rilog.domain.auth.application.oauth.model.OAuthLoginAttempt;
import kr.rilog.domain.auth.application.oauth.model.OAuthLoginResult;
import kr.rilog.domain.auth.application.oauth.model.SocialLoginUser;
import kr.rilog.domain.auth.application.oauth.usecase.CompleteOAuthLogin;
import kr.rilog.domain.auth.application.oauth.usecase.StartOAuthLogin;
import kr.rilog.domain.auth.application.port.oauth.OAuthLoginAttemptStore;
import kr.rilog.domain.auth.exception.AuthException;
import kr.rilog.domain.auth.infrastructure.github.RestClientGithubAccessTokenClient;
import kr.rilog.domain.auth.infrastructure.github.RestClientGithubUserClient;
import kr.rilog.domain.auth.infrastructure.mysql.MysqlOAuthLoginAttemptStore;
import kr.rilog.global.exception.RilogInfrastructureException;
import kr.rilog.support.ServiceSupport;
import kr.rilog.support.testdouble.MutableClock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static kr.rilog.domain.auth.application.oauth.model.SocialLoginProvider.GITHUB;
import static kr.rilog.domain.auth.exception.AuthErrorInformation.INVALID_OAUTH_STATE;
import static kr.rilog.global.exception.GlobalExceptionInformation.INTERNAL_SERVER_ERROR;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;

@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:rilog-oauth-state;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "github.oauth.client-id=test-github-client-id"
})
class OAuthLoginAttemptIntegrationTest extends ServiceSupport {

    private static final Instant STARTED_AT = Instant.parse("2026-01-02T03:04:05Z");
    private static final String REDIRECT_URL = "/feeds?page=1";
    private static final String AUTHORIZATION_CODE = "test-authorization-code";

    @Autowired
    private StartOAuthLogin startOAuthLogin;

    @Autowired
    private CompleteOAuthLogin completeOAuthLogin;

    @Autowired
    private OAuthLoginAttemptStore loginAttemptStore;

    @Autowired
    private MysqlOAuthLoginAttemptStore mysqlLoginAttemptStore;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @MockitoSpyBean
    private MutableClock clock;

    @MockitoSpyBean
    private RestClientGithubAccessTokenClient accessTokenClient;

    @MockitoSpyBean
    private RestClientGithubUserClient userClient;

    @BeforeEach
    void resetLoginAttempts() {
        jdbcTemplate.update("DELETE FROM oauth_login_attempt");
        clock.fix(STARTED_AT);
    }

    @Test
    @DisplayName("GitHub 로그인 시작은 state 해시를 저장하고 콜백은 복귀 URL을 복원한다.")
    void callbackConsumesHashedStateAndRestoresRedirect() {
        String state = startLogin();
        OAuthAccessToken accessToken = new OAuthAccessToken("test-access-token");
        doReturn(accessToken).when(accessTokenClient).exchange(AUTHORIZATION_CODE);
        doReturn(new SocialLoginUser(GITHUB, "101", "octocat", "https://example.com/avatar.png"))
                .when(userClient).getUser(accessToken);

        assertThat(jdbcTemplate.queryForObject("SELECT state_hash FROM oauth_login_attempt", String.class))
                .matches("[a-f0-9]{64}")
                .isNotEqualTo(state);

        OAuthLoginResult result = completeOAuthLogin.complete(GITHUB, AUTHORIZATION_CODE, state);

        assertThat(result.user().getGithubId()).isEqualTo(101L);
        assertThat(result.redirectUrl()).isEqualTo(REDIRECT_URL);
        assertInvalidState(state);
    }

    @Test
    @DisplayName("같은 state를 동시에 소비하면 한 요청만 통과한다.")
    void concurrentConsumptionSucceedsOnlyOnce() throws Exception {
        String state = startLogin();
        CyclicBarrier start = new CyclicBarrier(2);

        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(() -> consumeAtBarrier(start, state));
            var second = executor.submit(() -> consumeAtBarrier(start, state));

            assertThat(new boolean[]{first.get(15, TimeUnit.SECONDS).isPresent(),
                    second.get(15, TimeUnit.SECONDS).isPresent()})
                    .containsExactlyInAnyOrder(true, false);
        }
    }

    @Test
    @DisplayName("state는 로그인 시작 5분 후 정리 작업 전에도 거절한다.")
    void expiredStateIsRejectedAtBoundary() {
        String state = startLogin();
        clock.fix(STARTED_AT.plus(Duration.ofMinutes(5)));

        assertThat(loginAttemptStore.consume(GITHUB, state)).isEmpty();
    }

    @Test
    @DisplayName("행을 잠군 뒤 만료 시각에 도달한 state는 거절한다.")
    void stateExpiringDuringLookupIsRejected() {
        String state = startLogin();
        Instant expiresAt = STARTED_AT.plus(Duration.ofMinutes(5));
        doReturn(expiresAt.minusNanos(1), expiresAt).when(clock).instant();

        assertThat(loginAttemptStore.consume(GITHUB, state)).isEmpty();
    }

    @Test
    @DisplayName("만료 정리는 만료된 state만 삭제한다.")
    void cleanupPreservesLiveState() {
        startLogin();
        clock.fix(STARTED_AT.plus(Duration.ofMinutes(1)));
        String liveState = startLogin();
        clock.fix(STARTED_AT.plus(Duration.ofMinutes(5)));

        mysqlLoginAttemptStore.deleteExpiredAttempts();

        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM oauth_login_attempt", Integer.class))
                .isEqualTo(1);
        assertThat(loginAttemptStore.consume(GITHUB, liveState))
                .contains(new OAuthLoginAttempt(liveState, REDIRECT_URL));
    }

    @Test
    @DisplayName("GitHub 토큰 교환이 실패해도 이미 소비된 state는 다시 쓸 수 없다.")
    void failedExchangeDoesNotRestoreState() {
        String state = startLogin();
        doThrow(new RilogInfrastructureException(INTERNAL_SERVER_ERROR))
                .when(accessTokenClient).exchange(AUTHORIZATION_CODE);

        assertThatThrownBy(() -> completeOAuthLogin.complete(GITHUB, AUTHORIZATION_CODE, state))
                .isInstanceOf(RilogInfrastructureException.class);

        assertInvalidState(state);
    }

    private String startLogin() {
        return UriComponentsBuilder.fromUri(startOAuthLogin.start(GITHUB, REDIRECT_URL))
                .build().getQueryParams().getFirst("state");
    }

    private Optional<OAuthLoginAttempt> consumeAtBarrier(CyclicBarrier start, String state) throws Exception {
        start.await(5, TimeUnit.SECONDS);
        return loginAttemptStore.consume(GITHUB, state);
    }

    private void assertInvalidState(String state) {
        assertThatThrownBy(() -> completeOAuthLogin.complete(GITHUB, AUTHORIZATION_CODE, state))
                .isInstanceOfSatisfying(AuthException.class, exception ->
                        assertThat(exception.getErrorInformation()).isEqualTo(INVALID_OAUTH_STATE));
    }
}
