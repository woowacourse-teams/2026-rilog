package kr.rilog.domain.auth.scheduler;

import kr.rilog.domain.auth.infrastructure.mysql.MysqlOAuthLoginAttemptStore;
import kr.rilog.domain.auth.infrastructure.mysql.MysqlRefreshSessionStore;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.concurrent.TimeUnit;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "auth.session.cleanup", name = "enabled", havingValue = "true", matchIfMissing = true)
public class AuthSessionCleanupScheduler {

    private final MysqlRefreshSessionStore refreshSessionStore;
    private final MysqlOAuthLoginAttemptStore oauthLoginAttemptStore;

    @Scheduled(fixedDelay = 1, initialDelay = 1, timeUnit = TimeUnit.MINUTES)
    public void cleanupRefreshSessions() {
        refreshSessionStore.deleteExpiredSessions();
    }

    @Scheduled(fixedDelay = 1, initialDelay = 1, timeUnit = TimeUnit.MINUTES)
    public void cleanupOAuthAttempts() {
        oauthLoginAttemptStore.deleteExpiredAttempts();
    }
}
