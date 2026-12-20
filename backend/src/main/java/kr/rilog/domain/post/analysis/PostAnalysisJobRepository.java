package kr.rilog.domain.post.analysis;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface PostAnalysisJobRepository extends Repository<PostAnalysisJob, Long> {

    // 호출자가 게시글을 먼저 잠근다. 기존 작업만 PK로 잠가 서로 다른 글의 첫 등록이
    // post_id 유일 인덱스의 빈 구간을 함께 잠그지 않게 한다.
    default Optional<PostAnalysisJob> findForUpdateByPostId(Long postId) {
        return findJobId(postId).flatMap(this::findByIdForUpdate);
    }

    @Query("select job.id from PostAnalysisJob job where job.postId = :postId")
    Optional<Long> findJobId(Long postId);

    @Query("select job.postId from PostAnalysisJob job where job.id = :id")
    Optional<Long> findPostId(Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select job from PostAnalysisJob job where job.id = :id")
    Optional<PostAnalysisJob> findByIdForUpdate(Long id);

    PostAnalysisJob save(PostAnalysisJob job);

    @Query("""
            select job.id from PostAnalysisJob job
            where (job.status in (PENDING, RETRY_WAIT) and job.nextRunAt <= :now)
               or (job.status = PROCESSING and job.leaseUntil <= :now)
            order by coalesce(job.nextRunAt, job.leaseUntil), job.id
            """)
    List<Long> findDueJobIds(LocalDateTime now, Pageable page);

    @Query("""
            select job.id from PostAnalysisJob job
            where job.classificationDeadlineAt <= :now
            order by job.classificationDeadlineAt, job.id
            """)
    List<Long> findOverdueClassificationIds(LocalDateTime now, Pageable page);

    @Query("""
            select job.id from Post post join PostAnalysisJob job on post.id = job.postId
            where post.status = PUBLISHED and post.visibility = PUBLIC
              and post.postType = STANDARD and post.deletedAt is null
              and post.category = UNCATEGORIZED and post.categorySource = AUTO
              and job.classificationDeadlineAt is null
            order by post.id
            """)
    List<Long> findUnscheduledClassifications(Pageable page);

    @Query("""
            select post.id from Post post
            where post.status = PUBLISHED and post.visibility = PUBLIC
              and post.postType = STANDARD and post.deletedAt is null
              and post.category = UNCATEGORIZED and post.categorySource = AUTO
              and not exists (select 1 from PostAnalysisJob job where job.postId = post.id)
            order by post.id
            """)
    List<Long> findUnregisteredPosts(Pageable page);

    @Modifying
    @Query("""
            update PostAnalysisJob job
               set job.status = CANCELLED, job.generation = job.generation + 1, job.nextRunAt = null,
                   job.retryCount = 0, job.claimToken = null, job.leaseUntil = null,
                   job.classificationDeadlineAt = null, job.lastFailureReason = null, job.lastFailedAt = null
             where job.status <> CANCELLED and job.postId in
                   (select post.id from Post post where post.colog.id = :cologId and post.deletedAt is not null)
            """)
    void cancelDeletedCologPosts(Long cologId);
}
