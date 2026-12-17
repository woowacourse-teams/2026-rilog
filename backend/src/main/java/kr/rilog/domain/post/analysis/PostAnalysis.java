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

    @Column(nullable = false)
    private int repetition;

    @Column(nullable = false)
    private int qualityScore;

    @Column(nullable = false, length = 100)
    private String modelName;

    @Column(nullable = false)
    private LocalDateTime analyzedAt;
}
