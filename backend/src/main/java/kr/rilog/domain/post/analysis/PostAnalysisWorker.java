package kr.rilog.domain.post.analysis;

import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.PROVIDER_CONFIGURATION_ERROR;
import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.PROVIDER_UNAVAILABLE;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "post.analysis.enabled", havingValue = "true")
public class PostAnalysisWorker {

    private static final Duration PROVIDER_COOLDOWN = Duration.ofMinutes(1);

    private final PostAnalysisExecutionService execution;
    private final PostAnalysisClient client;
    private final Clock clock;
    private final PostAnalysisConfigurationAlert configurationAlert;
    private volatile Instant providerPausedUntil = Instant.MIN;
    private volatile boolean providerConfigurationBlocked;

    public boolean isProviderPaused() {
        return providerConfigurationBlocked || clock.instant().isBefore(providerPausedUntil);
    }

    public void process(Long jobId) {
        if (isProviderPaused()) {
            return;
        }
        var claimed = execution.claim(jobId);
        if (claimed.isEmpty()) {
            return;
        }
        var claim = claimed.get();
        PostAnalysisResult result;
        try {
            result = client.analyze(claim.text());
        } catch (PostAnalysisCallException failure) {
            handleFailure(claim, failure);
            return;
        }
        execution.completeIfCurrent(claim, result);
    }

    private void handleFailure(ClaimedPostAnalysis claim, PostAnalysisCallException failure) {
        if (failure.kind() == PROVIDER_CONFIGURATION_ERROR) {
            providerConfigurationBlocked = true;
            try {
                execution.returnToQueueIfCurrent(claim, failure.reason());
            } finally {
                configurationAlert.notifyOperations(claim.jobId(), failure.reason());
            }
            return;
        }
        pauseIfProviderUnavailable(failure);
        execution.recordFailureIfCurrent(claim, failure);
    }

    private void pauseIfProviderUnavailable(PostAnalysisCallException failure) {
        if (failure.kind() == PROVIDER_UNAVAILABLE) {
            Duration retryAfter = failure.retryAfter();
            Duration delay = retryAfter != null && retryAfter.compareTo(PROVIDER_COOLDOWN) > 0
                    ? retryAfter : PROVIDER_COOLDOWN;
            providerPausedUntil = clock.instant().plus(delay);
        }
    }
}
