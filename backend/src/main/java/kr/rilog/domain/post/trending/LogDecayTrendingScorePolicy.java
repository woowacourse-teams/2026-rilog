package kr.rilog.domain.post.trending;

import kr.rilog.domain.post.entity.enums.Category;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDateTime;

public class LogDecayTrendingScorePolicy implements TrendingScorePolicy {

    private static final double FIRST_WEEK_WEIGHT = 2.0;
    private static final double EARLY_WEIGHT = 0.8;
    private static final int FIRST_WEEK_END_DAYS = 7;
    private static final int EARLY_DECAY_END_DAYS = 8;
    private static final int LATE_DECAY_START_DAYS = 14;
    private static final double LATE_DECAY_HALF_LIFE_DAYS = 7;
    private static final double LOG_LATE_DECAY_START = Math.log1p(LATE_DECAY_START_DAYS);
    private static final double LATE_START_WEIGHT = 1 / (1 + LOG_LATE_DECAY_START / Math.log1p(7));
    private static final BigDecimal COMMENT_BONUS_RATE = new BigDecimal("0.05");
    private static final BigDecimal LEGACY_TECH_BONUS = new BigDecimal("0.50");
    private static final BigDecimal ANALYZED_TECH_BONUS = new BigDecimal("0.30");
    private static final BigDecimal MIN_QUALITY_WEIGHT = new BigDecimal("0.70");
    private static final BigDecimal QUALITY_WEIGHT_PER_POINT = new BigDecimal("0.006");

    private final double decayLog;
    private final boolean useAnalysis;

    public LogDecayTrendingScorePolicy(double halfLifeDays, boolean useAnalysis) {
        if (!Double.isFinite(halfLifeDays) || halfLifeDays <= 0) {
            throw new IllegalArgumentException("트렌딩 감쇠 기준 일수는 양수여야 합니다.");
        }
        this.decayLog = Math.log1p(halfLifeDays);
        this.useAnalysis = useAnalysis;
    }

    @Override
    public BigDecimal calculate(TrendingCandidate candidate, LocalDateTime evaluatedAt) {
        double elapsedDays = Math.max(0, Duration.between(candidate.publishedAt(), evaluatedAt).toSeconds() / 86_400.0);
        BigDecimal bonus = BigDecimal.valueOf(candidate.externalCommentCount())
                .multiply(COMMENT_BONUS_RATE)
                .add(techBonus(candidate))
                .min(BigDecimal.ONE);
        return BigDecimal.valueOf(candidate.viewCount())
                .multiply(BigDecimal.valueOf(timeWeight(elapsedDays)))
                .multiply(BigDecimal.ONE.add(bonus))
                .multiply(qualityWeight(candidate.qualityScore()));
    }

    private BigDecimal techBonus(TrendingCandidate candidate) {
        if (useAnalysis) {
            return candidate.recommendedCategory() == Category.TECH ? ANALYZED_TECH_BONUS : BigDecimal.ZERO;
        }
        return candidate.category() == Category.TECH ? LEGACY_TECH_BONUS : BigDecimal.ZERO;
    }

    private BigDecimal qualityWeight(Integer score) {
        if (!useAnalysis || score == null) {
            return BigDecimal.ONE;
        }
        return MIN_QUALITY_WEIGHT.add(QUALITY_WEIGHT_PER_POINT.multiply(BigDecimal.valueOf(score)));
    }

    private double timeWeight(double elapsedDays) {
        if (elapsedDays <= FIRST_WEEK_END_DAYS) {
            return FIRST_WEEK_WEIGHT;
        }
        if (elapsedDays <= EARLY_DECAY_END_DAYS) {
            double progress = (elapsedDays - FIRST_WEEK_END_DAYS) / (EARLY_DECAY_END_DAYS - FIRST_WEEK_END_DAYS);
            return FIRST_WEEK_WEIGHT - (FIRST_WEEK_WEIGHT - EARLY_WEIGHT) * progress;
        }
        if (elapsedDays <= LATE_DECAY_START_DAYS) {
            double progress = (elapsedDays - EARLY_DECAY_END_DAYS) / (LATE_DECAY_START_DAYS - EARLY_DECAY_END_DAYS);
            return EARLY_WEIGHT + (LATE_START_WEIGHT - EARLY_WEIGHT) * progress;
        }
        // 로그 감쇠 설정을 바꿔도 14일 기준점에서 끊기지 않게 연결한다.
        double logDecayRatio = (decayLog + LOG_LATE_DECAY_START) / (decayLog + Math.log1p(elapsedDays));
        double additionalDecay = Math.pow(0.5, (elapsedDays - LATE_DECAY_START_DAYS) / LATE_DECAY_HALF_LIFE_DAYS);
        return LATE_START_WEIGHT * logDecayRatio * additionalDecay;
    }
}
