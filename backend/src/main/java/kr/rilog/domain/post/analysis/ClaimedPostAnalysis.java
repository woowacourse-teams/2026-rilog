package kr.rilog.domain.post.analysis;

public record ClaimedPostAnalysis(
        Long jobId,
        Long postId,
        long generation,
        int analysisVersion,
        String contentHash,
        String claimToken,
        String text
) {
}
