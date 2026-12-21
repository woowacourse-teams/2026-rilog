package kr.rilog.domain.post.analysis;

import kr.rilog.domain.post.entity.enums.Category;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.INVALID_RESPONSE;

public record PostAnalysisResult(
        Category recommendedCategory,
        int informationDensity,
        int specificity,
        int originality,
        int repetition,
        List<String> keywords,
        String modelName
) {

    static final int MAX_KEYWORDS = 5;
    static final int MAX_KEYWORD_LENGTH = 100;
    private static final Pattern WHITESPACE = Pattern.compile("\\s+", Pattern.UNICODE_CHARACTER_CLASS);

    public PostAnalysisResult {
        if (recommendedCategory == null || recommendedCategory == Category.UNCATEGORIZED) {
            throw new PostAnalysisCallException(INVALID_RESPONSE, "INVALID_CATEGORY");
        }
        if (!isValidScore(informationDensity) || !isValidScore(specificity)
                || !isValidScore(originality) || !isValidScore(repetition)) {
            throw new PostAnalysisCallException(INVALID_RESPONSE, "INVALID_QUALITY_SCORE");
        }
        if (modelName == null || modelName.isBlank() || modelName.length() > 100) {
            throw new PostAnalysisCallException(INVALID_RESPONSE, "INVALID_MODEL_NAME");
        }
        keywords = normalizeKeywords(keywords);
    }

    public int qualityScore() {
        return Math.round(100f * (informationDensity + specificity + originality + 4 - repetition) / 16);
    }

    private static boolean isValidScore(int score) {
        return score >= 0 && score <= 4;
    }

    private static List<String> normalizeKeywords(List<String> keywords) {
        if (keywords == null) {
            throw new PostAnalysisCallException(INVALID_RESPONSE, "INVALID_KEYWORDS");
        }
        return keywords.stream()
                .map(PostAnalysisResult::normalizeKeyword)
                .filter(keyword -> !keyword.isEmpty())
                .distinct()
                .limit(MAX_KEYWORDS)
                .toList();
    }

    private static String normalizeKeyword(String keyword) {
        if (keyword == null) {
            throw new PostAnalysisCallException(INVALID_RESPONSE, "INVALID_KEYWORD");
        }
        String normalized = WHITESPACE.matcher(keyword).replaceAll(" ").strip().toLowerCase(Locale.ROOT);
        if (normalized.codePointCount(0, normalized.length()) > MAX_KEYWORD_LENGTH) {
            throw new PostAnalysisCallException(INVALID_RESPONSE, "INVALID_KEYWORD_LENGTH");
        }
        return normalized;
    }
}
