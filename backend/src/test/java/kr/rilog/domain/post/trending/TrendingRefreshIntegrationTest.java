package kr.rilog.domain.post.trending;

import kr.rilog.domain.blog.entity.Blog;
import kr.rilog.domain.blog.repository.BlogRepository;
import kr.rilog.domain.post.analysis.PostAnalysisExecutionService;
import kr.rilog.domain.post.analysis.PostAnalysisJobRepository;
import kr.rilog.domain.post.analysis.PostAnalysisJobService;
import kr.rilog.domain.post.analysis.PostAnalysisResult;
import kr.rilog.domain.post.entity.Post;
import kr.rilog.domain.post.entity.enums.Category;
import kr.rilog.domain.post.repository.PostFeedQueryRepository;
import kr.rilog.domain.post.repository.TrendingPostRepository;
import kr.rilog.domain.user.entity.User;
import kr.rilog.domain.user.repository.UserRepository;
import kr.rilog.support.ServiceSupport;
import kr.rilog.support.fixure.PostFixture;
import kr.rilog.support.fixure.UserFixture;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.assertj.core.api.SoftAssertions.assertSoftly;

class TrendingRefreshIntegrationTest extends ServiceSupport {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 10, 21, 12, 0);

    @Autowired private PostAnalysisJobService postAnalysisJobService;
    @Autowired private PostAnalysisJobRepository postAnalysisJobRepository;
    @Autowired private PostAnalysisExecutionService postAnalysisExecutionService;
    @Autowired private TrendingCandidateRepository candidates;
    @Autowired private TrendingRefreshService refreshService;
    @Autowired private TrendingPostRepository trendingPosts;
    @Autowired private UserRepository users;
    @Autowired private BlogRepository blogs;
    @Autowired private PostFeedQueryRepository posts;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private TransactionTemplate transactionTemplate;

    @Test
    @DisplayName("같은 조회수와 발행 시각이면 고품질 글과 0점 글 사이에 미분석 글이 노출된다.")
    void ranksUnanalyzedPostBetweenHighAndZeroQualityPosts() {
        // given
        User author = user(1);
        Blog rilog = blogs.saveAndFlush(Blog.createRilog(author));
        Post high = viewedPost(rilog, author, "캐시 적용 실험");
        Post neutral = viewedPost(rilog, author, "분석 전");
        Post low = viewedPost(rilog, author, "작성중");
        analyze(high, new PostAnalysisResult(Category.DAILY, 4, 4, 4, 0, List.of(), "test"));
        analyze(low, new PostAnalysisResult(Category.DAILY, 0, 0, 0, 0, List.of(), "test"));
        var refresh = new TrendingRefreshService(candidates, new LogDecayTrendingScorePolicy(7, true), trendingPosts);

        // when
        refresh.refresh(high.getPublishedAt());

        // then
        assertThat(rankedIds()).containsExactly(high.getId(), neutral.getId(), low.getId());
        assertThat(jdbc.queryForList("select score from trending_post order by score desc", BigDecimal.class))
                .usingElementComparator(BigDecimal::compareTo)
                .containsExactly(BigDecimal.valueOf(260), BigDecimal.valueOf(200), BigDecimal.valueOf(140));
    }

    @Test
    @DisplayName("분석 버전에 관계없이 현재 본문과 해시가 일치하는 완료 작업만 순위에 반영한다.")
    void joinsOnlyCurrentCompletedAnalysis() {
        // given
        User author = user(1);
        Blog rilog = blogs.saveAndFlush(Blog.createRilog(author));
        Post current = viewedPost(rilog, author, "최신 결과");
        Post pending = viewedPost(rilog, author, "재분석 대기");
        Post legacy = viewedPost(rilog, author, "이전 기준");
        Post changed = viewedPost(rilog, author, "다른 본문");
        for (var post : List.of(current, pending, legacy, changed)) {
            analyze(post, new PostAnalysisResult(Category.RETROSPECT, 4, 3, 2, 1, List.of(), "test"));
        }
        jdbc.update("update post_analysis_job set status = 'PENDING', next_run_at = ? where post_id = ?",
                NOW, pending.getId());
        jdbc.update("update post_analysis_job set analysis_version = analysis_version + 1 where post_id = ?",
                legacy.getId());
        jdbc.update("update post_analysis_job set content_hash = ? where post_id = ?", "b".repeat(64), changed.getId());

        // when
        var result = candidates.findCandidates(NOW.minusMonths(2), NOW);

        // then
        LocalDateTime at = current.getPublishedAt();
        assertThat(result).containsExactlyInAnyOrder(
                new TrendingCandidate(current.getId(), at, 100, 0, Category.TECH, Category.RETROSPECT, 75),
                new TrendingCandidate(pending.getId(), at, 100, 0, Category.TECH, null, null),
                new TrendingCandidate(legacy.getId(), at, 100, 0, Category.TECH, Category.RETROSPECT, 75),
                new TrendingCandidate(changed.getId(), at, 100, 0, Category.TECH, null, null)
        );
    }

    @Test
    @DisplayName("갱신은 모든 후보의 점수와 기준 시각을 저장한다.")
    void refreshesAllCandidates() {
        // given
        User author = user(1);
        Blog rilog = blogs.saveAndFlush(Blog.createRilog(author));
        List<Long> equalScoreIds = new ArrayList<>();
        for (int i = 0; i < 38; i++) {
            equalScoreIds.add(post(rilog, author, NOW).getId());
        }
        Post newer = post(rilog, author, NOW.minusHours(1));
        Post older = post(rilog, author, NOW.minusDays(8));
        jdbc.update("insert into post_view_count (post_id, view_count) values (?, ?)", newer.getId(), 100L);
        jdbc.update("insert into post_view_count (post_id, view_count) values (?, ?)", older.getId(), 100L);

        // when
        int count = refreshService.refresh(NOW);

        // then
        List<Long> ranked = rankedIds();
        assertSoftly(softly -> {
            softly.assertThat(count).isEqualTo(40);
            softly.assertThat(ranked).startsWith(newer.getId(), older.getId());
            softly.assertThat(ranked.subList(2, ranked.size())).containsExactlyInAnyOrderElementsOf(equalScoreIds);
            softly.assertThat(jdbc.queryForObject("select min(calculated_at) from trending_post", LocalDateTime.class))
                    .isEqualTo(NOW);
            softly.assertThat(jdbc.queryForObject("select score from trending_post where post_id = ?",
                    BigDecimal.class, older.getId())).isEqualByComparingTo("120");
        });
    }

    @Test
    @DisplayName("정책이 바뀌면 같은 후보의 이전 순위가 새 점수 기준으로 교체된다.")
    void replacesScoreOnPolicyChange() {
        // given
        User author = user(1);
        Blog rilog = blogs.saveAndFlush(Blog.createRilog(author));
        Post newer = post(rilog, author, NOW);
        Post older = post(rilog, author, NOW.minusDays(8));
        trendingPosts.replaceAll(List.of(new TrendingScore(newer.getId(), BigDecimal.ONE),
                new TrendingScore(older.getId(), BigDecimal.ZERO)), NOW);
        var differentPolicy = new TrendingRefreshService(candidates,
                (candidate, at) -> candidate.postId().equals(older.getId()) ? BigDecimal.TEN : BigDecimal.ZERO,
                trendingPosts);

        // when
        differentPolicy.refresh(NOW);

        // then
        assertThat(rankedIds()).containsExactly(older.getId(), newer.getId());
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    @DisplayName("일부 또는 모든 후보가 비공개로 전환되면 다음 갱신에서 이전 순위를 제거한다.")
    void replacesSmallerOrEmptySnapshots(boolean keepPublicPost) {
        // given
        User author = user(1);
        Blog rilog = blogs.saveAndFlush(Blog.createRilog(author));
        Post first = post(rilog, author, NOW);
        post(rilog, author, NOW);
        refreshService.refresh(NOW);
        List<Long> expected = keepPublicPost ? List.of(first.getId()) : List.of();
        jdbc.update("update post set visibility = 'PRIVATE' where id <> ?", keepPublicPost ? first.getId() : -1L);

        // when
        int count = refreshService.refresh(NOW);

        // then
        assertThat(count).isEqualTo(expected.size());
        assertThat(rankedIds()).isEqualTo(expected);
    }

    @Test
    @DisplayName("교체 도중 저장이 실패하면 삭제와 앞선 삽입도 롤백하여 이전 순위를 보존한다.")
    void failedReplacementPreservesPreviousSnapshot() {
        // given
        User author = user(1);
        Blog rilog = blogs.saveAndFlush(Blog.createRilog(author));
        Post previous = post(rilog, author, NOW);
        Post replacement = post(rilog, author, NOW);
        trendingPosts.replaceAll(List.of(new TrendingScore(previous.getId(), BigDecimal.TEN)), NOW);

        // when
        Throwable failure = catchThrowable(() -> trendingPosts.replaceAll(List.of(
                new TrendingScore(replacement.getId(), BigDecimal.ONE),
                new TrendingScore(Long.MAX_VALUE, BigDecimal.ONE)
        ), NOW.plusHours(3)));

        // then
        assertThat(failure).isInstanceOf(DataIntegrityViolationException.class);
        assertThat(rankedIds()).containsExactly(previous.getId());
        assertThat(jdbc.queryForObject("select calculated_at from trending_post", LocalDateTime.class)).isEqualTo(NOW);
    }

    private Post viewedPost(Blog blog, User author, String body) {
        Post post = posts.saveAndFlush(PostFixture.publicPublishedRilogPostWithParagraph(blog, author, body));
        jdbc.update("insert into post_view_count (post_id, view_count) values (?, 100)", post.getId());
        return post;
    }

    private void analyze(Post post, PostAnalysisResult result) {
        transactionTemplate.executeWithoutResult(status -> postAnalysisJobService.onPublished(post));
        long jobId = postAnalysisJobRepository.findJobId(post.getId()).orElseThrow();
        var claim = postAnalysisExecutionService.claim(jobId).orElseThrow();
        postAnalysisExecutionService.completeIfCurrent(claim, result);
    }

    private User user(long id) {
        User user = UserFixture.user(id, "trending_user_" + id);
        user.completeOnboarding("작성자" + id, "trending_user_" + id, "소개", "https://example.com/profile.png",
                "https://github.com/user" + id, "user" + id + "@example.com");
        return users.saveAndFlush(user);
    }

    private Post post(Blog rilog, User author, LocalDateTime at) {
        return posts.saveAndFlush(PostFixture.publicPublishedRilogPostAt(rilog, author, at));
    }

    private List<Long> rankedIds() {
        return jdbc.queryForList("""
                select post_id from trending_post order by score desc, id desc
                """, Long.class);
    }
}
