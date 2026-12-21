package kr.rilog.domain.auth.scheduler;

import kr.rilog.domain.auth.infrastructure.mysql.MysqlOAuthLoginAttemptStore;
import kr.rilog.domain.auth.infrastructure.mysql.MysqlRefreshSessionStore;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.SystemEnvironmentPropertySource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.ScheduledAnnotationBeanPostProcessor;
import org.springframework.scheduling.config.CronTask;
import org.springframework.scheduling.config.ScheduledTask;

import java.time.Clock;
import java.util.Map;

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

    @Test
    @DisplayName("환경변수에서 지정한 정리 주기를 두 작업에 적용한다.")
    void appliesCleanupCronFromEnvironment() {
        contextRunner.withInitializer(context -> context.getEnvironment().getPropertySources().addFirst(
                new SystemEnvironmentPropertySource("cleanupTestEnvironment",
                        Map.of("AUTH_SESSION_CLEANUP_CRON", "0 15 3 * * *"))
        )).run(context -> {
            var tasks = context.getBean(ScheduledAnnotationBeanPostProcessor.class).getScheduledTasks();
            assertThat(tasks).extracting(ScheduledTask::getTask)
                    .hasOnlyElementsOfType(CronTask.class)
                    .extracting(task -> ((CronTask) task).getExpression())
                    .containsExactly("0 15 3 * * *", "0 15 3 * * *");
        });
    }

    @Configuration(proxyBeanMethods = false)
    @EnableScheduling
    static class SchedulingConfig {
    }
}
