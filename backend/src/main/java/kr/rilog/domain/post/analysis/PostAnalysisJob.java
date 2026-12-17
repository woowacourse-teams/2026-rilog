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
        }
    }

    private void startGeneration(PostAnalysisStatus nextStatus, LocalDateTime scheduledAt) {
        generation++;
        status = nextStatus;
        nextRunAt = scheduledAt;
        retryCount = 0;
        leaseUntil = null;
        claimToken = null;
    }
}
