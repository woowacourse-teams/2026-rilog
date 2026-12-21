package kr.rilog.domain.post.analysis;

import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDateTime;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "post.analysis.fallback.enabled", havingValue = "true", matchIfMissing = true)
public class PostAnalysisFallbackScheduler {

    private static final PageRequest BATCH = PageRequest.of(0, 32);

    private final PostAnalysisJobRepository postAnalysisJobRepository;
    private final PostAnalysisFallbackService fallback;
    private final Clock clock;

    @Scheduled(fixedDelay = 30_000, initialDelay = 30_000)
    public void recover() {
        postAnalysisJobRepository.findOverdueClassificationIds(LocalDateTime.now(clock), BATCH)
                .forEach(fallback::checkClassificationDeadline);
        postAnalysisJobRepository.findUnscheduledClassifications(BATCH)
                .forEach(fallback::checkClassificationDeadline);
        postAnalysisJobRepository.findUnregisteredPosts(BATCH)
                .forEach(fallback::registerIfMissing);
    }
}
