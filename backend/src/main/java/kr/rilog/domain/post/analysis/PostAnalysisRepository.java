package kr.rilog.domain.post.analysis;

import org.springframework.data.repository.Repository;

public interface PostAnalysisRepository extends Repository<PostAnalysis, Long> {

    boolean existsByPostIdAndContentHashAndAnalysisVersion(Long postId, String contentHash, int analysisVersion);

    PostAnalysis save(PostAnalysis analysis);
}
