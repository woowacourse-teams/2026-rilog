package kr.rilog.domain.post.trending;

import kr.rilog.domain.post.entity.enums.Category;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

class LogDecayTrendingScorePolicyTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 10, 21, 12, 0);
    private final TrendingScorePolicy policy = new LogDecayTrendingScorePolicy(7, true);

    @ParameterizedTest
    @CsvSource({
            "100, 0, 200",
            "100, 1, 210",
            "100, 19, 390",
            "100, 20, 400",
            "100, 9223372036854775807, 400",
            "0, 20, 0"
    })
    @DisplayName("외부 댓글마다 조회수의 5%를 더하되 20개부터는 100%까지만 가산한다.")
    void addsFivePercentPerCommentWithOneHundredPercentCap(long views, long comments, String expected) {
        // given
        var candidate = new TrendingCandidate(1L, NOW, views, comments, Category.DAILY, null, null);

        // when
        BigDecimal score = policy.calculate(candidate, NOW);

        // then
        assertThat(score).isEqualByComparingTo(expected);
    }

    @ParameterizedTest
    @CsvSource({
            "TECH, 0, 300",
            "TECH, 9, 390",
            "TECH, 10, 400",
            "TECH, 11, 400",
            "TECH, 9223372036854775807, 400",
            "RETROSPECT, 0, 200"
    })
    @DisplayName("새 정책을 끄면 품질 점수를 무시하고 표시 카테고리가 기술인 글에만 기존 50% 가산을 적용한다.")
    void restoresLegacyPolicy(Category category, long comments, String expected) {
        // given
        var legacy = new LogDecayTrendingScorePolicy(7, false);
        var candidate = new TrendingCandidate(1L, NOW, 100, comments, category, Category.DAILY, 100);

        // when
        BigDecimal score = legacy.calculate(candidate, NOW);

        // then
        assertThat(score).isEqualByComparingTo(expected);
    }

    @ParameterizedTest
    @CsvSource({
            "TECH, DAILY, 0, 200",
            "DAILY, TECH, 0, 260",
            "DAILY, TECH, 13, 390",
            "DAILY, TECH, 14, 400",
            "DAILY, TECH, 15, 400"
    })
    @DisplayName("AI 추천이 기술인 글에만 30%를 더하고 외부 댓글과 합쳐 100%로 제한한다.")
    void appliesTechCreditBeforeCap(Category displayed, Category recommended, long comments, String expected) {
        // given
        var candidate = new TrendingCandidate(1L, NOW, 100, comments, displayed, recommended, 50);

        // when
        BigDecimal score = policy.calculate(candidate, NOW);

        // then
        assertThat(score).isEqualByComparingTo(expected);
    }

    @ParameterizedTest
    @CsvSource({"0, 182", "25, 221", "50, 260", "100, 338"})
    @DisplayName("품질 점수에 따라 기술 가산을 포함한 점수에 0.7배부터 1.3배까지 적용한다.")
    void weightsScoreAfterBonus(int quality, String expected) {
        // given
        var candidate = new TrendingCandidate(1L, NOW, 100, 0, Category.TECH, Category.TECH, quality);

        // when
        BigDecimal score = policy.calculate(candidate, NOW);

        // then
        assertThat(score).isEqualByComparingTo(expected);
    }

    @ParameterizedTest
    @CsvSource({
            "0, 200",
            "24, 200",
            "168, 200",
            "180, 140",
            "192, 80",
            "264, 61.717443",
            "336, 43.434885",
            "360, 38.816728",
            "504, 20.108771",
            "672, 9.544436"
    })
    @DisplayName("발행 후 경계값과 중간 구간의 점수를 반영한다.")
    void appliesAgeDecayCurve(long elapsedHours, String expected) {
        // given
        var candidate = new TrendingCandidate(1L, NOW.minusHours(elapsedHours), 100, 0, Category.DAILY, null, null);

        // when
        BigDecimal score = policy.calculate(candidate, NOW).setScale(6, RoundingMode.HALF_UP);

        // then
        assertThat(score).isEqualByComparingTo(expected);
    }
}
