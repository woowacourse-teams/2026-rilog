package kr.rilog.domain.post.analysis;

import kr.rilog.domain.post.entity.Post;
import kr.rilog.domain.post.entity.vo.PostContent;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;

@Service
@Transactional(propagation = Propagation.MANDATORY)
@RequiredArgsConstructor
public class PostAnalysisJobService {

    private static final int ANALYSIS_VERSION = 1;
    private static final Duration EDIT_DELAY = Duration.ofSeconds(60);

    private final PostAnalysisJobRepository postAnalysisJobRepository;
    private final PostAnalysisRepository postAnalysisRepository;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public void onPublished(Post post) {
        if (post.isIncludedInTotalCount()) {
            schedule(new PostAnalysisJob(post.getId()), PostAnalysisInput.from(post.getContent()), Duration.ZERO);
        }
    }

    public void onUpdated(Post post, boolean previouslyEligible, PostContent previousContent) {
        if (!post.isIncludedInTotalCount()) {
            if (previouslyEligible) {
                onDeleted(post);
            }
            return;
        }
        var existing = postAnalysisJobRepository.findForUpdateByPostId(post.getId());
        PostAnalysisInput input = PostAnalysisInput.from(post.getContent());
        if (existing.isEmpty() && previouslyEligible && input.equals(PostAnalysisInput.from(previousContent))) {
            return;
        }
        PostAnalysisJob job = existing.orElseGet(() -> new PostAnalysisJob(post.getId()));
        schedule(job, input, previouslyEligible ? EDIT_DELAY : Duration.ZERO);
    }

    public void onDeleted(Post post) {
        postAnalysisJobRepository.findForUpdateByPostId(post.getId()).ifPresent(PostAnalysisJob::cancel);
    }

    public void onCologDeleted(Long cologId) {
        postAnalysisJobRepository.cancelDeletedCologPosts(cologId);
    }

    private void schedule(PostAnalysisJob job, PostAnalysisInput input, Duration delay) {
        String hash = input.hash();
        if (job.retainsInput(hash, ANALYSIS_VERSION)) {
            return;
        }

        PostAnalysisStatus status = nextStatus(job.getPostId(), hash, input.text().isBlank());
        LocalDateTime nextRunAt = status == PostAnalysisStatus.PENDING ? LocalDateTime.now(clock).plus(delay) : null;
        job.replaceInput(hash, ANALYSIS_VERSION, status, nextRunAt);
        PostAnalysisJob saved = postAnalysisJobRepository.save(job);
        if (status == PostAnalysisStatus.PENDING && delay.isZero()) {
            events.publishEvent(new PostAnalysisRequestedEvent(saved.getId()));
        }
    }

    private PostAnalysisStatus nextStatus(Long postId, String hash, boolean emptyInput) {
        if (emptyInput) {
            return PostAnalysisStatus.SKIPPED;
        }
        if (postAnalysisRepository.existsByPostIdAndContentHashAndAnalysisVersion(postId, hash, ANALYSIS_VERSION)) {
            return PostAnalysisStatus.COMPLETED;
        }
        return PostAnalysisStatus.PENDING;
    }
}
