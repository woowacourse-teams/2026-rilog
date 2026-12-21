package kr.rilog.domain.post.analysis;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import kr.rilog.domain.post.entity.enums.Category;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Getter
@Entity
@Table(name = "post_analysis")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class PostAnalysis {

    @Id
    private Long postId;

    @Column(nullable = false, length = 64)
    private String contentHash;

    @Column(nullable = false)
    private int analysisVersion;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Category recommendedCategory;

    @Column(nullable = false)
    private int informationDensity;

    @Column(nullable = false)
    private int specificity;

    @Column(nullable = false)
    private int originality;

    @Column(name = "repetition", nullable = false)
    private int slopScore;

    @Column(nullable = false)
    private int qualityScore;

    @Column(nullable = false, length = 100)
    private String modelName;

    @Column(nullable = false)
    private LocalDateTime analyzedAt;

    public static PostAnalysis from(ClaimedPostAnalysis job, PostAnalysisResult result, LocalDateTime analyzedAt) {
        PostAnalysis analysis = new PostAnalysis();
        analysis.postId = job.postId();
        analysis.contentHash = job.contentHash();
        analysis.analysisVersion = job.analysisVersion();
        analysis.recommendedCategory = result.recommendedCategory();
        analysis.informationDensity = result.informationDensity();
        analysis.specificity = result.specificity();
        analysis.originality = result.originality();
        analysis.slopScore = result.slopScore();
        analysis.qualityScore = result.qualityScore();
        analysis.modelName = result.modelName();
        analysis.analyzedAt = analyzedAt;
        return analysis;
    }
}
