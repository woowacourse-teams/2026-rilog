package kr.rilog.domain.post.analysis;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Clock;
import java.time.LocalDateTime;

import static org.springframework.transaction.event.TransactionPhase.AFTER_COMMIT;

@Slf4j
@Component
@ConditionalOnProperty(name = "post.analysis.enabled", havingValue = "true")
public class PostAnalysisRecoveryScheduler {

    private static final PageRequest BATCH = PageRequest.of(0, 16);

    private final PostAnalysisJobRepository postAnalysisJobRepository;
    private final PostAnalysisWorker worker;
    private final TaskExecutor executor;
    private final Clock clock;

    public PostAnalysisRecoveryScheduler(
            PostAnalysisJobRepository postAnalysisJobRepository,
            PostAnalysisWorker worker,
            @Qualifier("postAnalysisExecutor") TaskExecutor executor,
            Clock clock
    ) {
        this.postAnalysisJobRepository = postAnalysisJobRepository;
        this.worker = worker;
        this.executor = executor;
        this.clock = clock;
    }

    @TransactionalEventListener(phase = AFTER_COMMIT)
    public void onRequested(PostAnalysisRequestedEvent event) {
        submit(event.jobId());
    }

    @Scheduled(fixedDelay = 30_000, initialDelay = 30_000)
    public void recover() {
        if (!worker.isProviderPaused()) {
            postAnalysisJobRepository.findDueJobIds(LocalDateTime.now(clock), BATCH).forEach(this::submit);
        }
    }

    private void submit(Long jobId) {
        if (worker.isProviderPaused()) {
            return;
        }
        try {
            executor.execute(() -> process(jobId));
        } catch (TaskRejectedException rejected) {
            log.debug("event=post_analysis_queue_full jobId={}", jobId);
        }
    }

    private void process(Long jobId) {
        try {
            worker.process(jobId);
        } catch (RuntimeException failure) {
            // 외부 응답과 JDBC 파라미터가 예외에 포함될 수 있어 유형만 기록한다.
            log.error("event=post_analysis_execution_error jobId={} exceptionType={}",
                    jobId, failure.getClass().getSimpleName());
        }
    }
}
