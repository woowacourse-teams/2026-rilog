package kr.rilog.domain.post.analysis;

import kr.rilog.domain.post.entity.Post;
import kr.rilog.domain.post.repository.PostRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.Optional;

import static kr.rilog.domain.post.analysis.PostAnalysisJobService.CLASSIFICATION_TIMEOUT;
import static kr.rilog.domain.post.entity.enums.PostStatus.PUBLISHED;

@Service
@RequiredArgsConstructor
class PostAnalysisFallbackService {

    private final PostAnalysisJobRepository jobs;
    private final PostRepository posts;
    private final PostAnalysisJobService registration;
    private final Clock clock;

    @Transactional
    public void checkClassificationDeadline(Long jobId) {
        jobs.findPostId(jobId).flatMap(this::lockPost).ifPresent(post ->
                jobs.findByIdForUpdate(jobId).ifPresent(job -> checkClassificationDeadline(post, job))
        );
    }

    private void checkClassificationDeadline(Post post, PostAnalysisJob job) {
        if (!post.isIncludedInTotalCount() || !post.isAwaitingAutomaticCategory()) {
            job.clearClassificationDeadline();
            return;
        }
        LocalDateTime now = LocalDateTime.now(clock);
        // 기존 서버가 등록한 작업은 첫 분류 기한이 없으므로 등록 당시의 실행 예약 시각을 활용한다.
        LocalDateTime nextRunAt = job.getNextRunAt();
        LocalDateTime anchor = nextRunAt != null && nextRunAt.isBefore(now) ? nextRunAt : now;
        job.setClassificationDeadlineIfMissing(anchor.plus(CLASSIFICATION_TIMEOUT));
        if (job.getStatus() == PostAnalysisStatus.SKIPPED || job.isClassificationOverdue(now)) {
            post.applyDefaultCategoryIfUncategorized();
            job.clearClassificationDeadline();
        }
    }

    @Transactional
    public void registerIfMissing(Long postId) {
        lockPost(postId)
                .filter(Post::isIncludedInTotalCount)
                .filter(Post::isAwaitingAutomaticCategory)
                .filter(post -> jobs.findJobId(post.getId()).isEmpty())
                .ifPresent(registration::onPublished);
    }

    private Optional<Post> lockPost(Long postId) {
        return posts.findForUpdateByIdAndStatusAndDeletedAtIsNull(postId, PUBLISHED);
    }
}
