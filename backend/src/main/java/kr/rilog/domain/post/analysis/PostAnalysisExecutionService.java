package kr.rilog.domain.post.analysis;

import kr.rilog.domain.post.entity.Post;
import kr.rilog.domain.post.repository.PostRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.PERMANENT;
import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.PROVIDER_UNAVAILABLE;
import static kr.rilog.domain.post.entity.enums.PostStatus.PUBLISHED;

@Slf4j
@Service
@RequiredArgsConstructor
class PostAnalysisExecutionService {

    private static final Duration LEASE = Duration.ofSeconds(45);
    private static final List<Duration> RETRY_DELAYS = List.of(
            Duration.ofMinutes(1), Duration.ofMinutes(5), Duration.ofMinutes(30)
    );

    private final PostRepository postRepository;
    private final PostAnalysisJobRepository jobs;
    private final PostAnalysisJobService registration;
    private final PostAnalysisRepository analyses;
    private final PostSearchKeywordRepository keywords;
    private final Clock clock;

    @Transactional
    public Optional<ClaimedPostAnalysis> claim(Long jobId) {
        var locked = jobs.findPostId(jobId).flatMap(postId -> lockPostAndJob(postId, jobId));
        LocalDateTime now = LocalDateTime.now(clock);
        if (locked.isEmpty() || !locked.get().job().isDue(now)) {
            return Optional.empty();
        }

        var entry = locked.get();
        PostAnalysisJob job = entry.job();
        PostAnalysisInput input = PostAnalysisInput.from(entry.post().getContent());
        if (!job.getContentHash().equals(input.hash())) {
            registration.onUpdated(entry.post(), true, entry.post().getContent());
            return Optional.empty();
        }
        if (job.getStatus() == PostAnalysisStatus.PROCESSING && job.getRetryCount() >= RETRY_DELAYS.size()) {
            recordFailure(job, "lease_expired", now, null);
            return Optional.empty();
        }

        job.claim(UUID.randomUUID().toString(), now.plus(LEASE));
        return Optional.of(new ClaimedPostAnalysis(job.getId(), job.getPostId(), job.getGeneration(),
                job.getAnalysisVersion(), job.getContentHash(), job.getClaimToken(), input.text()));
    }

    @Transactional
    public void completeIfCurrent(ClaimedPostAnalysis claim, PostAnalysisResult result) {
        currentClaim(claim).ifPresent(entry -> {
            analyses.save(PostAnalysis.from(claim, result, LocalDateTime.now(clock)));
            keywords.replaceAll(claim.postId(), result.keywords());
            entry.post().applyAnalyzedCategory(result.recommendedCategory());
            entry.job().complete();
        });
    }

    @Transactional
    public void recordFailureIfCurrent(ClaimedPostAnalysis claim, PostAnalysisCallException failure) {
        currentClaim(claim).ifPresent(entry -> {
            PostAnalysisJob job = entry.job();
            LocalDateTime now = LocalDateTime.now(clock);
            Duration delay = retryDelay(job, failure);
            recordFailure(job, failure.reason(), now, delay == null ? null : now.plus(delay));
        });
    }

    @Transactional
    public void returnToQueueIfCurrent(ClaimedPostAnalysis claim, String reason) {
        currentClaim(claim).ifPresent(entry -> entry.job().returnToQueue(reason, LocalDateTime.now(clock)));
    }

    private Optional<LockedPostAndJob> currentClaim(ClaimedPostAnalysis claim) {
        return lockPostAndJob(claim.postId(), claim.jobId())
                .filter(entry -> entry.job().ownsClaim(claim, LocalDateTime.now(clock)))
                .filter(entry -> claim.contentHash().equals(PostAnalysisInput.from(entry.post().getContent()).hash()));
    }

    private Optional<LockedPostAndJob> lockPostAndJob(Long postId, Long jobId) {
        // 게시글 수정 경로와 잠금 순서를 맞춘다.
        return postRepository.findForUpdateByIdAndStatusAndDeletedAtIsNull(postId, PUBLISHED)
                .filter(Post::isIncludedInTotalCount)
                .flatMap(post -> jobs.findByIdForUpdate(jobId).map(job -> new LockedPostAndJob(post, job)));
    }

    private Duration retryDelay(PostAnalysisJob job, PostAnalysisCallException failure) {
        if (failure.kind() == PERMANENT || (job.getRetryCount() >= RETRY_DELAYS.size()
                && failure.kind() != PROVIDER_UNAVAILABLE)) {
            return null;
        }
        int index = Math.min(job.getRetryCount(), RETRY_DELAYS.size() - 1);
        Duration delay = RETRY_DELAYS.get(index);
        Duration providerDelay = failure.retryAfter();
        return providerDelay != null && providerDelay.compareTo(delay) > 0 ? providerDelay : delay;
    }

    private void recordFailure(PostAnalysisJob job, String reason, LocalDateTime now, LocalDateTime retryAt) {
        job.recordFailure(reason, now, retryAt);
        log.warn("event=post_analysis_failed jobId={} status={} reason={} nextRunAt={}",
                job.getId(), job.getStatus(), reason, retryAt);
    }

    private record LockedPostAndJob(Post post, PostAnalysisJob job) {
    }
}
