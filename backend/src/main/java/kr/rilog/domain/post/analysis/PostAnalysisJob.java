package kr.rilog.domain.post.analysis;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.Objects;

@Getter
@Entity
@Table(name = "post_analysis_job")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class PostAnalysisJob {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private Long postId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private PostAnalysisStatus status;

    @Column(nullable = false, length = 64)
    private String contentHash;

    @Column(nullable = false)
    private int analysisVersion;

    @Column(nullable = false)
    private long generation;

    private LocalDateTime nextRunAt;

    @Column(nullable = false)
    private int retryCount;

    private LocalDateTime leaseUntil;

    @Column(length = 36)
    private String claimToken;

    private LocalDateTime classificationDeadlineAt;

    @Column(length = 80)
    private String lastFailureReason;

    private LocalDateTime lastFailedAt;

    PostAnalysisJob(Long postId) {
        this.postId = postId;
    }

    boolean retainsInput(String hash, int version) {
        return status != PostAnalysisStatus.CANCELLED && hash.equals(contentHash) && version == analysisVersion;
    }

    void replaceInput(String hash, int version, PostAnalysisStatus nextStatus, LocalDateTime scheduledAt) {
        contentHash = hash;
        analysisVersion = version;
        startGeneration(nextStatus, scheduledAt);
    }

    void cancel() {
        if (status != PostAnalysisStatus.CANCELLED) {
            startGeneration(PostAnalysisStatus.CANCELLED, null);
            clearClassificationDeadline();
        }
    }

    void setClassificationDeadlineIfMissing(LocalDateTime deadline) {
        if (classificationDeadlineAt == null) {
            classificationDeadlineAt = deadline;
        }
    }

    void clearClassificationDeadline() {
        classificationDeadlineAt = null;
    }

    boolean isClassificationOverdue(LocalDateTime now) {
        return classificationDeadlineAt != null && !classificationDeadlineAt.isAfter(now);
    }

    boolean isDue(LocalDateTime now) {
        return switch (status) {
            case PENDING, RETRY_WAIT -> nextRunAt != null && !nextRunAt.isAfter(now);
            case PROCESSING -> leaseUntil != null && !leaseUntil.isAfter(now);
            default -> false;
        };
    }

    void claim(String token, LocalDateTime until) {
        if (status == PostAnalysisStatus.PROCESSING) {
            retryCount++;
        }
        status = PostAnalysisStatus.PROCESSING;
        nextRunAt = null;
        claimToken = token;
        leaseUntil = until;
    }

    boolean ownsClaim(ClaimedPostAnalysis claim, LocalDateTime now) {
        return status == PostAnalysisStatus.PROCESSING
                && leaseUntil != null && leaseUntil.isAfter(now)
                && generation == claim.generation()
                && analysisVersion == claim.analysisVersion()
                && Objects.equals(postId, claim.postId())
                && Objects.equals(claimToken, claim.claimToken())
                && Objects.equals(contentHash, claim.contentHash());
    }

    void complete() {
        finishAttempt(PostAnalysisStatus.COMPLETED, null);
        clearClassificationDeadline();
        lastFailureReason = null;
        lastFailedAt = null;
    }

    void recordFailure(String reason, LocalDateTime failedAt, LocalDateTime retryAt) {
        if (retryAt != null) {
            retryCount++;
        }
        finishAttempt(retryAt == null ? PostAnalysisStatus.REVIEW_REQUIRED : PostAnalysisStatus.RETRY_WAIT, retryAt);
        lastFailureReason = reason;
        lastFailedAt = failedAt;
    }

    void returnToQueue(String reason, LocalDateTime failedAt) {
        finishAttempt(PostAnalysisStatus.PENDING, failedAt);
        lastFailureReason = reason;
        lastFailedAt = failedAt;
    }

    private void finishAttempt(PostAnalysisStatus nextStatus, LocalDateTime retryAt) {
        status = nextStatus;
        nextRunAt = retryAt;
        leaseUntil = null;
        claimToken = null;
    }

    private void startGeneration(PostAnalysisStatus nextStatus, LocalDateTime scheduledAt) {
        generation++;
        finishAttempt(nextStatus, scheduledAt);
        retryCount = 0;
        lastFailureReason = null;
        lastFailedAt = null;
    }
}
