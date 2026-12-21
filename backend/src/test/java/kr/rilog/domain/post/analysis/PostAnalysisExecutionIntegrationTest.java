package kr.rilog.domain.post.analysis;

import kr.rilog.domain.blog.entity.Blog;
import kr.rilog.domain.blog.repository.BlogMemberRepository;
import kr.rilog.domain.blog.repository.BlogRepository;
import kr.rilog.domain.post.entity.enums.Category;
import kr.rilog.domain.post.repository.PostRepository;
import kr.rilog.domain.post.service.PostCommandService;
import kr.rilog.domain.post.service.dto.command.PostSaveCommand;
import kr.rilog.domain.post.service.dto.command.PostUpdateCommand;
import kr.rilog.domain.user.entity.User;
import kr.rilog.domain.user.repository.UserRepository;
import kr.rilog.support.ServiceSupport;
import kr.rilog.support.fixure.BlogMemberFixture;
import kr.rilog.support.fixure.UserFixture;
import kr.rilog.support.testdouble.MutableClock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.task.SyncTaskExecutor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.JsonNode;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static java.time.ZoneOffset.UTC;
import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.PROVIDER_CONFIGURATION_ERROR;
import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.PROVIDER_UNAVAILABLE;
import static kr.rilog.domain.post.entity.enums.Category.DAILY;
import static kr.rilog.domain.post.entity.enums.Category.RETROSPECT;
import static kr.rilog.domain.post.entity.enums.Category.TECH;
import static kr.rilog.domain.post.entity.enums.CategorySource.MANUAL;
import static kr.rilog.domain.post.entity.enums.PostVisibility.PRIVATE;
import static kr.rilog.domain.post.entity.enums.PostVisibility.PUBLIC;
import static kr.rilog.support.fixure.PostContentFixture.content;
import static kr.rilog.support.fixure.PostContentFixture.paragraph;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.SoftAssertions.assertSoftly;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PostAnalysisExecutionIntegrationTest extends ServiceSupport {

    private static final Instant PUBLISHED_AT = Instant.parse("2026-12-17T04:00:00Z");
    private static final String INITIAL_BODY = "동시성 제어를 적용한 게시글";

    @Autowired private PostAnalysisExecutionService execution;
    @Autowired private PostAnalysisJobRepository jobs;
    @Autowired private PostCommandService posts;
    @Autowired private PostRepository postRepository;
    @Autowired private UserRepository users;
    @Autowired private BlogRepository blogs;
    @Autowired private BlogMemberRepository members;
    @Autowired private MutableClock clock;
    @Autowired private JdbcTemplate jdbc;

    private User writer;
    private Blog blog;

    @BeforeEach
    void createAuthorBlog() {
        clock.fix(PUBLISHED_AT);
        writer = users.saveAndFlush(UserFixture.completedWithNicknameAndSlug("작성자", "analysis_writer"));
        blog = blogs.saveAndFlush(Blog.createRilog(writer));
        members.saveAndFlush(BlogMemberFixture.owner(blog, writer));
    }

    @Test
    @DisplayName("최신 분석 결과와 검색 키워드를 저장하면 작업이 완료되고 선점이 해제된다.")
    void completesAnalysisWithCategoryScoreAndKeywords() {
        // given
        long postId = publish();
        var claim = execution.claim(jobId(postId)).orElseThrow();
        var result = result(TECH, List.of(" Caffeine ", "CAFFEINE", "조회수 집계", "cafe", "café"));

        // when
        execution.completeIfCurrent(claim, result);

        // then
        assertSoftly(softly -> {
            softly.assertThat(status(postId)).isEqualTo("COMPLETED");
            softly.assertThat(hasActiveClaim(postId)).isFalse();
            softly.assertThat(postRepository.findById(postId).orElseThrow().getCategory()).isEqualTo(TECH);
            softly.assertThat(analysis(postId)).containsExactly(new SavedAnalysis("TECH", 75, claim.contentHash()));
            softly.assertThat(keywords(postId)).containsExactlyInAnyOrder("caffeine", "조회수 집계", "cafe", "café");
            softly.assertThat(auditedKeywordCount(postId)).isEqualTo(4);
        });
    }

    @Test
    @DisplayName("복구 스케줄러는 기한이 된 작업을 가져오고 AI 호출은 DB 트랜잭션 밖에서 수행한다.")
    void recoversDueJobsAndCallsAiOutsideTransaction() {
        // given
        long postId = publish();
        var worker = new PostAnalysisWorker(execution, body -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            assertThat(body).isEqualTo(INITIAL_BODY);
            return result(TECH, List.of());
        }, clock, mock(PostAnalysisConfigurationAlert.class));
        var recovery = new PostAnalysisRecoveryScheduler(jobs, worker, new SyncTaskExecutor(), clock);

        // when
        recovery.recover();

        // then
        assertThat(status(postId)).isEqualTo("COMPLETED");
    }

    @Test
    @DisplayName("Gemini 설정 오류가 발생하면 이후 점검에서는 호출하지 않고 작업을 큐에 남긴다.")
    void pausesForConfigurationErrorWithoutConsumingRetry() {
        // given
        long postId = publish();
        long jobId = jobId(postId);
        var client = mock(PostAnalysisClient.class);
        var alert = mock(PostAnalysisConfigurationAlert.class);
        when(client.analyze(INITIAL_BODY)).thenThrow(
                new PostAnalysisCallException(PROVIDER_CONFIGURATION_ERROR, "GEMINI_HTTP_403"));
        var worker = new PostAnalysisWorker(execution, client, clock, alert);
        worker.process(jobId);
        clock.fix(PUBLISHED_AT.plus(Duration.ofDays(8)));
        var recovery = new PostAnalysisRecoveryScheduler(jobs, worker, new SyncTaskExecutor(), clock);

        // when
        recovery.recover();

        // then
        assertThat(status(postId)).isEqualTo("PENDING");
        assertThat(jdbc.queryForObject("select retry_count from post_analysis_job where id = ?",
                Integer.class, jobId)).isZero();
        verify(client).analyze(INITIAL_BODY);
        verify(alert).notifyOperations(jobId, "GEMINI_HTTP_403");
    }

    @Test
    @DisplayName("키를 수정하고 워커를 재시작하면 대기 중인 작업을 복구한다.")
    void resumesPendingJobAfterWorkerRestarts() {
        // given
        long postId = publish();
        var alert = mock(PostAnalysisConfigurationAlert.class);
        var blockedWorker = new PostAnalysisWorker(execution, body -> {
            throw new PostAnalysisCallException(PROVIDER_CONFIGURATION_ERROR, "GEMINI_API_KEY_INVALID");
        }, clock, alert);
        blockedWorker.process(jobId(postId));
        var restartedWorker = new PostAnalysisWorker(execution, body -> result(TECH, List.of()), clock, alert);
        var recovery = new PostAnalysisRecoveryScheduler(jobs, restartedWorker, new SyncTaskExecutor(), clock);

        // when
        recovery.recover();

        // then
        assertThat(status(postId)).isEqualTo("COMPLETED");
        assertThat(postRepository.findById(postId).orElseThrow().getCategory()).isEqualTo(TECH);
    }

    @Test
    @DisplayName("일시적인 공급자 오류는 재시도 기한을 지나면 같은 워커가 다시 처리한다.")
    void retriesTemporaryProviderFailureWithoutRestart() {
        // given
        long postId = publish();
        var client = mock(PostAnalysisClient.class);
        when(client.analyze(INITIAL_BODY))
                .thenThrow(new PostAnalysisCallException(PROVIDER_UNAVAILABLE, "GEMINI_HTTP_503"))
                .thenReturn(result(TECH, List.of()));
        var worker = new PostAnalysisWorker(execution, client, clock, mock(PostAnalysisConfigurationAlert.class));
        worker.process(jobId(postId));
        clock.fix(PUBLISHED_AT.plusSeconds(60));
        var recovery = new PostAnalysisRecoveryScheduler(jobs, worker, new SyncTaskExecutor(), clock);

        // when
        recovery.recover();

        // then
        assertThat(status(postId)).isEqualTo("COMPLETED");
    }

    @Test
    @DisplayName("재분석에서 빈 키워드 목록을 받으면 이전 키워드를 지우고 사용자가 지정한 카테고리를 유지한다.")
    void replacesKeywordsAndPreservesManualCategory() {
        // given
        long postId = publish();
        long jobId = jobId(postId);
        execution.completeIfCurrent(execution.claim(jobId).orElseThrow(), result(TECH, List.of("MySQL")));
        posts.update(new PostUpdateCommand(blog.getSlug(), "수정 제목", text("수정된 본문"),
                null, PUBLIC, null, null, false), postId, writer.getId());
        clock.fix(PUBLISHED_AT.plusSeconds(60));
        var claim = execution.claim(jobId).orElseThrow();
        posts.update(new PostUpdateCommand(blog.getSlug(), "수정 제목", text("수정된 본문"),
                DAILY, PUBLIC, null, null, true), postId, writer.getId());

        // when
        execution.completeIfCurrent(claim, result(RETROSPECT, List.of()));

        // then
        var post = postRepository.findById(postId).orElseThrow();
        assertSoftly(softly -> {
            softly.assertThat(post.getCategory()).isEqualTo(DAILY);
            softly.assertThat(post.getCategorySource()).isEqualTo(MANUAL);
            softly.assertThat(analysis(postId)).containsExactly(new SavedAnalysis("RETROSPECT", 75, claim.contentHash()));
            softly.assertThat(keywords(postId)).isEmpty();
        });
    }

    @Test
    @DisplayName("응답 대기 중 본문이 수정되면 이전 분석을 버리고 새 입력의 예약을 유지한다.")
    void discardsResultWhenBodyChanges() {
        // given
        long postId = publish();
        var previous = execution.claim(jobId(postId)).orElseThrow();
        posts.update(new PostUpdateCommand(blog.getSlug(), "수정 제목", text("완전히 달라진 내용"),
                null, PUBLIC, null, null, false), postId, writer.getId());

        // when
        execution.completeIfCurrent(previous, result(TECH, List.of("stale")));

        // then
        assertThat(status(postId)).isEqualTo("PENDING");
        assertThat(analysis(postId)).isEmpty();
        assertThat(keywords(postId)).isEmpty();
    }

    @Test
    @DisplayName("응답 대기 중 글이 비공개로 변경되면 분석 결과를 버린다.")
    void discardsResultWhenPostBecomesPrivate() {
        // given
        long postId = publish();
        var previous = execution.claim(jobId(postId)).orElseThrow();
        posts.update(new PostUpdateCommand(blog.getSlug(), "제목", text(INITIAL_BODY),
                null, PRIVATE, null, null, false), postId, writer.getId());

        // when
        execution.completeIfCurrent(previous, result(TECH, List.of("stale")));

        // then
        assertThat(status(postId)).isEqualTo("CANCELLED");
        assertThat(analysis(postId)).isEmpty();
        assertThat(keywords(postId)).isEmpty();
    }

    @Test
    @DisplayName("선점 기한이 지나 새 워커가 인계하면 이전 토큰의 결과가 반영되지 않는다.")
    void ignoresExpiredWorkerAfterRecovery() {
        // given
        long postId = publish();
        long jobId = jobId(postId);
        var previous = execution.claim(jobId).orElseThrow();
        clock.fix(PUBLISHED_AT.plusSeconds(46));
        var recovered = execution.claim(jobId).orElseThrow();

        // when
        execution.completeIfCurrent(previous, result(TECH, List.of("stale")));

        // then
        assertThat(recovered.claimToken()).isNotEqualTo(previous.claimToken());
        assertThat(status(postId)).isEqualTo("PROCESSING");
        assertThat(analysis(postId)).isEmpty();
    }

    @Test
    @DisplayName("일시적인 호출 오류가 나면 요청된 재시도 시각까지 작업을 선점할 수 없다.")
    void honorsLongerRetryAfter() {
        // given
        long postId = publish();
        long jobId = jobId(postId);
        var claim = execution.claim(jobId).orElseThrow();

        // when
        execution.recordFailureIfCurrent(claim,
                new PostAnalysisCallException(PROVIDER_UNAVAILABLE, "GEMINI_HTTP_429", Duration.ofSeconds(90)));

        // then
        String waitingStatus = status(postId);
        LocalDateTime retryAt = nextRunAt(postId);
        clock.fix(PUBLISHED_AT.plusSeconds(89));
        var beforeRetry = execution.claim(jobId);
        clock.fix(PUBLISHED_AT.plusSeconds(90));
        var onRetry = execution.claim(jobId);
        assertSoftly(softly -> {
            softly.assertThat(waitingStatus).isEqualTo("RETRY_WAIT");
            softly.assertThat(retryAt).isEqualTo(LocalDateTime.ofInstant(PUBLISHED_AT.plusSeconds(90), UTC));
            softly.assertThat(beforeRetry).isEmpty();
            softly.assertThat(onRetry).isPresent();
        });
    }

    @Test
    @Tag("mysql")
    @DisplayName("두 워커가 같은 작업을 동시에 선점하면 하나만 작업을 가져간다.")
    void grantsClaimToOneWorkerUnderContention() throws Exception {
        // given
        long postId = publish();
        long jobId = jobId(postId);
        var start = new CyclicBarrier(2);
        List<Optional<ClaimedPostAnalysis>> claims;

        // when
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                return execution.claim(jobId);
            });
            var second = executor.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                return execution.claim(jobId);
            });
            claims = List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
        }

        // then
        assertThat(claims.stream().flatMap(Optional::stream)).hasSize(1);
        assertThat(status(postId)).isEqualTo("PROCESSING");
    }

    private long publish() {
        return posts.publish(new PostSaveCommand(blog.getSlug(), "제목", text(INITIAL_BODY),
                null, PUBLIC, null, null), writer.getId()).postId();
    }

    private JsonNode text(String body) {
        return content(paragraph(body)).getContent();
    }

    private PostAnalysisResult result(Category category, List<String> keywords) {
        return new PostAnalysisResult(category, 4, 3, 2, 1, keywords, "test-model");
    }

    private long jobId(long postId) {
        return jdbc.queryForObject("select id from post_analysis_job where post_id = ?", Long.class, postId);
    }

    private String status(long postId) {
        return jdbc.queryForObject("select status from post_analysis_job where post_id = ?", String.class, postId);
    }

    private boolean hasActiveClaim(long postId) {
        return jdbc.queryForObject("""
                select claim_token is not null or lease_until is not null
                from post_analysis_job where post_id = ?
                """, Boolean.class, postId);
    }

    private LocalDateTime nextRunAt(long postId) {
        return jdbc.queryForObject("select next_run_at from post_analysis_job where post_id = ?",
                (rs, row) -> rs.getObject("next_run_at", LocalDateTime.class), postId);
    }

    private List<SavedAnalysis> analysis(long postId) {
        return jdbc.query("""
                select recommended_category, quality_score, content_hash
                from post_analysis where post_id = ?
                """, (rs, row) -> new SavedAnalysis(rs.getString("recommended_category"),
                rs.getInt("quality_score"), rs.getString("content_hash")), postId);
    }

    private List<String> keywords(long postId) {
        return jdbc.queryForList("select keyword from post_search_keyword where post_id = ?", String.class, postId);
    }

    private long auditedKeywordCount(long postId) {
        return jdbc.queryForObject("""
                select count(*) from post_search_keyword
                where post_id = ? and created_at is not null and updated_at is not null and deleted_at is null
                """, Long.class, postId);
    }

    private record SavedAnalysis(String category, int qualityScore, String contentHash) {
    }
}
