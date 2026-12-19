package kr.rilog.domain.post.analysis;

import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
@RequiredArgsConstructor
public class PostSearchKeywordRepository {

    private final EntityManager entityManager;

    public void replaceAll(Long postId, List<String> keywords) {
        entityManager.createQuery("delete from PostSearchKeyword keyword where keyword.id.postId = :postId")
                .setParameter("postId", postId)
                .executeUpdate();
        keywords.forEach(keyword -> entityManager.persist(new PostSearchKeyword(postId, keyword)));
    }
}
