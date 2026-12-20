package kr.rilog.domain.post.analysis;

import org.springframework.data.repository.Repository;

public interface PostAnalysisRepository extends Repository<PostAnalysis, Long> {

    boolean existsByPostIdAndContentHash(Long postId, String contentHash);

    PostAnalysis save(PostAnalysis analysis);
}
