package kr.rilog.domain.auth.scheduler;

import kr.rilog.domain.auth.infrastructure.mysql.MysqlOAuthLoginAttemptStore;
import kr.rilog.domain.auth.infrastructure.mysql.MysqlRefreshSessionStore;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.ScheduledAnnotationBeanPostProcessor;

import java.time.Clock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

class AuthSessionCleanupSchedulerTest {

    private final ApplicationContextRunner contextRunner = new ApplicationContextRunner()
            .withUserConfiguration(SchedulingConfig.class, AuthSessionCleanupScheduler.class, MysqlRefreshSessionStore.class,
                    MysqlOAuthLoginAttemptStore.class)
            .withBean(JdbcTemplate.class, () -> mock(JdbcTemplate.class))
            .withBean(Clock.class, Clock::systemUTC);

    @Test
    @DisplayName("자동 정리를 끄면 저장소는 사용 가능하고 정리 작업은 등록되지 않는다.")
    void disablesScheduledCleanupWithoutDisablingStores() {
        contextRunner.withPropertyValues("auth.session.cleanup.enabled=false").run(context -> {
            assertThat(context).hasSingleBean(MysqlRefreshSessionStore.class)
                    .hasSingleBean(MysqlOAuthLoginAttemptStore.class)
                    .doesNotHaveBean(AuthSessionCleanupScheduler.class);
            assertThat(context.getBean(ScheduledAnnotationBeanPostProcessor.class).getScheduledTasks()).isEmpty();
        });
    }

    @Configuration(proxyBeanMethods = false)
    @EnableScheduling
    static class SchedulingConfig {
    }
}
