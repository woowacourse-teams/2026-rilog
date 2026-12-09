package kr.rilog.domain.auth.scheduler;

import kr.rilog.domain.auth.infrastructure.mysql.MysqlOAuthLoginAttemptStore;
import kr.rilog.domain.auth.infrastructure.mysql.MysqlRefreshSessionStore;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "auth.session.cleanup", name = "enabled", havingValue = "true", matchIfMissing = true)
public class AuthSessionCleanupScheduler {

    private static final String CLEANUP_CRON = "${auth.session.cleanup.cron:0 0 2 * * *}";
    private static final String CLEANUP_ZONE = "Asia/Seoul";

    private final MysqlRefreshSessionStore refreshSessionStore;
    private final MysqlOAuthLoginAttemptStore oauthLoginAttemptStore;

    @Scheduled(cron = CLEANUP_CRON, zone = CLEANUP_ZONE)
    public void cleanupRefreshSessions() {
        logCleanup("refresh_session", refreshSessionStore.deleteExpiredSessions());
    }

    @Scheduled(cron = CLEANUP_CRON, zone = CLEANUP_ZONE)
    public void cleanupOAuthAttempts() {
        logCleanup("oauth_login_attempt", oauthLoginAttemptStore.deleteExpiredAttempts());
    }

    private void logCleanup(String table, int deletedCount) {
        log.atInfo()
                .addKeyValue("event", "auth_session_cleanup_completed")
                .addKeyValue("table", table)
                .addKeyValue("deletedCount", deletedCount)
                .log("만료 인증 데이터 정리 완료: table={}, deletedCount={}", table, deletedCount);
    }
}
