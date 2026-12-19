package kr.rilog.domain.post.analysis;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import kr.rilog.global.entity.BaseEntity;
import lombok.AccessLevel;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.io.Serializable;

@Entity
@Table(name = "post_search_keyword")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class PostSearchKeyword extends BaseEntity {

    @EmbeddedId
    private Key id;

    public PostSearchKeyword(Long postId, String keyword) {
        this.id = new Key(postId, keyword);
    }

    @Embeddable
    @EqualsAndHashCode
    @NoArgsConstructor(access = AccessLevel.PROTECTED)
    @AllArgsConstructor
    public static class Key implements Serializable {

        @Column(nullable = false)
        private Long postId;

        @Column(nullable = false, length = 100)
        private String keyword;
    }
}
