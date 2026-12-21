package kr.rilog.domain.post.analysis;

import kr.rilog.domain.auth.application.GlobalRole;
import kr.rilog.domain.auth.application.port.token.AccessTokenProvider;
import kr.rilog.domain.blog.entity.Blog;
import kr.rilog.domain.blog.service.CologCommandService;
import kr.rilog.domain.blog.repository.BlogMemberRepository;
import kr.rilog.domain.blog.repository.BlogRepository;
import kr.rilog.domain.post.controller.dto.response.FullFeedPostResponse.PostItemResponse;
import kr.rilog.domain.post.entity.enums.Category;
import kr.rilog.domain.post.entity.enums.PostVisibility;
import kr.rilog.domain.post.repository.PostRepository;
import kr.rilog.domain.post.service.DraftCommandService;
import kr.rilog.domain.post.service.FeedService;
import kr.rilog.domain.post.service.PostCommandService;
import kr.rilog.domain.post.service.dto.command.DraftSaveCommand;
import kr.rilog.domain.post.service.dto.command.FullFeedSearchCommand;
import kr.rilog.domain.post.service.dto.command.PostSaveCommand;
import kr.rilog.domain.post.service.dto.command.PostUpdateCommand;
import kr.rilog.domain.upload.event.TagAssetsEvent;
import kr.rilog.domain.user.entity.User;
import kr.rilog.domain.user.repository.UserRepository;
import kr.rilog.global.exception.RilogInfrastructureException;
import kr.rilog.support.PostWebIntegrationSupport;
import kr.rilog.support.fixure.BlogFixture;
import kr.rilog.support.fixure.BlogMemberFixture;
import kr.rilog.support.fixure.PostContentFixture;
import kr.rilog.support.fixure.PostFixture;
import kr.rilog.support.fixure.UserFixture;
import kr.rilog.support.testdouble.MutableClock;
import kr.rilog.support.testdouble.PublicationEventFailure;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.test.context.event.ApplicationEvents;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static java.time.ZoneOffset.UTC;
import static kr.rilog.domain.post.entity.enums.Category.DAILY;
import static kr.rilog.domain.post.entity.enums.Category.TECH;
import static kr.rilog.domain.post.entity.enums.Category.UNCATEGORIZED;
import static kr.rilog.domain.post.entity.enums.CategorySource.AUTO;
import static kr.rilog.domain.post.entity.enums.PostVisibility.PRIVATE;
import static kr.rilog.domain.post.entity.enums.PostVisibility.PUBLIC;
import static kr.rilog.global.exception.GlobalExceptionInformation.INTERNAL_SERVER_ERROR;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.assertj.core.api.SoftAssertions.assertSoftly;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class PostAnalysisRegistrationIntegrationTest extends PostWebIntegrationSupport {

    private static final Instant PUBLISHED_AT = Instant.parse("2026-12-12T04:00:00Z");
    private final JsonMapper mapper = JsonMapper.builder().build();

    @Autowired private PostCommandService posts;
    @Autowired private DraftCommandService drafts;
    @Autowired private CologCommandService cologs;
    @Autowired private WebApplicationContext context;
    @Autowired private AccessTokenProvider tokens;
    @Autowired private FeedService feeds;
    @Autowired private PostRepository postRepository;
    @Autowired private PostAnalysisFallbackService fallback;
    @Autowired private PostAnalysisJobRepository analysisJobs;
    @Autowired private UserRepository users;
    @Autowired private BlogRepository blogs;
    @Autowired private BlogMemberRepository members;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private PublicationEventFailure eventFailure;
    @Autowired private MutableClock clock;

    private Blog blog;
    private User writer;

    @BeforeEach
    void createAuthorBlog() {
        clock.fix(PUBLISHED_AT);
        writer = users.saveAndFlush(UserFixture.completedWithNicknameAndSlug("작성자", "queue_writer"));
        blog = blogs.saveAndFlush(Blog.createRilog(writer));
        members.saveAndFlush(BlogMemberFixture.owner(blog, writer));
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = "TECH")
    @DisplayName("발행 요청에서 카테고리를 생략하거나 기술로 보내도 미분류 글을 조회할 수 있고 등록된 작업 ID로 실행을 요청한다.")
    void publishesUncategorizedPostAndRequestsPendingJob(String submittedCategory, ApplicationEvents events) throws Exception {
        // given
        var mvc = MockMvcBuilders.webAppContextSetup(context).build();
        var request = publicPostRequest(paragraph("발행 본문"));
        if (submittedCategory != null) {
            request.put("category", submittedCategory);
        }
        String token = tokens.issue(writer.getId(), GlobalRole.USER, blog.getSlug()).value();

        // when
        var result = mvc.perform(post("/v1/posts")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content(request.toString()));

        // then
        var response = result.andExpect(status().isCreated()).andReturn().getResponse();
        long postId = mapper.readTree(response.getContentAsByteArray()).at("/data/postId").longValue();
        Job job = job(postId);

        var requestedJobIds = events.stream(PostAnalysisRequestedEvent.class)
                .map(PostAnalysisRequestedEvent::jobId).toList();
        var analysisCount = jdbc.queryForObject(
                "select count(*) from post_analysis where post_id = ?", Long.class, postId);
        assertSoftly(softly -> {
            softly.assertThat(job.status()).isEqualTo("PENDING");
            softly.assertThat(job.nextRunAt()).isEqualTo(LocalDateTime.ofInstant(PUBLISHED_AT, UTC));
            softly.assertThat(requestedJobIds).containsExactly(job.id());
            softly.assertThat(analysisCount).isZero();
        });
        mvc.perform(get("/v1/blogs/{slug}/posts/{postId}", blog.getSlug(), postId))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.category").value("미분류"));
        assertThat(feeds.readFullFeedPostList(new FullFeedSearchCommand(null, null, 0, 10)).posts())
                .extracting(PostItemResponse::category).containsExactly("미분류");
        assertThat(feeds.readFullFeedPostList(new FullFeedSearchCommand(TECH, null, 0, 10)).posts()).isEmpty();
    }

    @Test
    @DisplayName("임시저장 시 작업은 없고 카테고리 없이 초안을 발행하면 미분류 글과 대기 작업이 생긴다.")
    void draftIsQueuedOnlyWhenPublished() throws Exception {
        // given
        var mvc = MockMvcBuilders.webAppContextSetup(context).build();
        String token = tokens.issue(writer.getId(), GlobalRole.USER, blog.getSlug()).value();
        JsonNode content = paragraph("초안에서 완성한 글");
        long draftId = drafts.saveDraft(new DraftSaveCommand("초안", content), writer.getId()).draftId();
        var jobsBeforePublication = jobs(draftId);

        // when
        var result = mvc.perform(put("/v1/drafts/{draftId}/publish", draftId)
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(publicPostRequest(content).toString()));

        // then
        result.andExpect(status().isOk());
        assertThat(jobsBeforePublication).isEmpty();
        assertThat(postRepository.findById(draftId).orElseThrow().getCategory()).isEqualTo(UNCATEGORIZED);
        assertThat(job(draftId).status()).isEqualTo("PENDING");
    }

    @Test
    @DisplayName("카테고리를 생략하고 기존 글의 본문을 수정하면 분류를 유지하고 첫 분석을 예약한다.")
    void editingWithoutCategoryPreservesExistingClassificationAndQueuesAnalysis() throws Exception {
        // given
        var mvc = MockMvcBuilders.webAppContextSetup(context).build();
        String token = tokens.issue(writer.getId(), GlobalRole.USER, blog.getSlug()).value();
        var existing = postRepository.saveAndFlush(PostFixture.dailyPublicPublishedRilogPost(blog, writer));
        var request = publicPostRequest(paragraph("새로 작성한 본문"));

        // when
        var result = mvc.perform(put("/v1/posts/{postId}", existing.getId())
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(request.toString()));

        // then
        result.andExpect(status().isOk());
        assertThat(postRepository.findById(existing.getId()).orElseThrow().getCategory()).isEqualTo(DAILY);
        Job scheduled = job(existing.getId());
        assertThat(scheduled.status()).isEqualTo("PENDING");
        assertThat(scheduled.nextRunAt()).isEqualTo(LocalDateTime.ofInstant(PUBLISHED_AT.plusSeconds(60), UTC));
    }

    @Test
    @DisplayName("발행 트랜잭션의 후속 단계에서 실패하면 게시글과 분석 작업이 함께 롤백된다.")
    void rollsBackJobWithPostWhenPublicationFails() {
        // given
        eventFailure.failOn(TagAssetsEvent.Attach.class);

        // when
        Throwable failure = catchThrowable(() -> publish(PUBLIC, null));

        // then
        assertThat(failure)
                .isInstanceOf(RilogInfrastructureException.class)
                .extracting("errorInformation").isEqualTo(INTERNAL_SERVER_ERROR);
        assertThat(postRepository.count()).isZero();
        assertThat(jdbc.queryForObject("select count(*) from post_analysis_job", Long.class)).isZero();
    }

    @Test
    @DisplayName("연속 본문 수정은 같은 작업을 마지막 변경 시각에서 60초 뒤로 미루고 동일 본문 저장은 예약을 유지한다.")
    void retainsOneJobForLatestChangedBody() {
        // given
        long postId = publish(PUBLIC, null);
        Job initial = job(postId);

        // when
        clock.fix(PUBLISHED_AT.plusSeconds(5));
        update(postId, "첫 수정", PUBLIC);
        clock.fix(PUBLISHED_AT.plusSeconds(15));
        update(postId, "두 번째 수정", PUBLIC);
        Job changed = job(postId);

        clock.fix(PUBLISHED_AT.plusSeconds(30));
        update(postId, "두 번째 수정", PUBLIC);

        // then
        Job afterSameBodySave = job(postId);
        var expectedRunAt = LocalDateTime.ofInstant(PUBLISHED_AT.plusSeconds(75), UTC);
        assertSoftly(softly -> {
            softly.assertThat(changed.id()).isEqualTo(initial.id());
            softly.assertThat(changed.generation()).isEqualTo(initial.generation() + 2);
            softly.assertThat(changed.nextRunAt()).isEqualTo(expectedRunAt);
            softly.assertThat(afterSameBodySave).isEqualTo(changed);
        });
    }

    @Test
    @DisplayName("마지막으로 분석한 본문으로 되돌리면 분석 버전이 달라도 이전 결과를 재사용한다.")
    void reusesResultWhenEditRestoresLastAnalyzedBody(ApplicationEvents events) {
        // given
        long postId = publish(PUBLIC, null);
        jdbc.update("""
                insert into post_analysis
                    (post_id, content_hash, analysis_version, recommended_category, information_density,
                     specificity, originality, repetition, quality_score, model_name, analyzed_at)
                select post_id, content_hash, analysis_version + 1, 'TECH', 4, 3, 2, 1, 75, 'test', current_timestamp
                from post_analysis_job where post_id = ?
                """, postId);
        jdbc.update("update post_analysis_job set status = 'COMPLETED', next_run_at = null where post_id = ?", postId);
        update(postId, "다른 본문", PUBLIC);
        Job beforeRestoration = job(postId);
        events.clear();

        // when
        update(postId, "발행 본문", PUBLIC);

        // then
        Job restored = job(postId);
        assertSoftly(softly -> {
            softly.assertThat(beforeRestoration.status()).isEqualTo("PENDING");
            softly.assertThat(restored.status()).isEqualTo("COMPLETED");
            softly.assertThat(restored.nextRunAt()).isNull();
            softly.assertThat(events.stream(PostAnalysisRequestedEvent.class)).isEmpty();
        });
    }

    @Test
    @DisplayName("비공개 글을 공개하면 즉시 실행할 작업이 등록되고 다시 비공개로 바꾸면 취소된다.")
    void schedulesPrivatePostOnPublicationAndCancelsItOncePrivate() {
        // given
        long postId = publish(PRIVATE, null);
        var jobsWhilePrivate = jobs(postId);

        // when
        clock.fix(PUBLISHED_AT.plusSeconds(10));
        update(postId, "발행 본문", PUBLIC);
        Job released = job(postId);

        update(postId, "발행 본문", PRIVATE);

        // then
        assertThat(jobsWhilePrivate).isEmpty();
        assertThat(released.status()).isEqualTo("PENDING");
        assertThat(released.nextRunAt()).isEqualTo(LocalDateTime.ofInstant(PUBLISHED_AT.plusSeconds(10), UTC));
        assertThat(job(postId).status()).isEqualTo("CANCELLED");
    }

    @Test
    @DisplayName("이미지만 발행한 글은 작업을 건너뛰고 본문을 추가하면 새 입력으로 분석을 예약한다.")
    void schedulesSkippedInputWhenPostGetsText(ApplicationEvents events) {
        // given
        var image = PostContentFixture.content(PostContentFixture.imageBlock(PostContentFixture.IMAGE_URL_A));
        long postId = posts.publish(new PostSaveCommand(blog.getSlug(), "이미지 글", image.getContent(), null,
                PUBLIC, null, null), writer.getId()).postId();
        Job skipped = job(postId);
        var requestsBeforeEdit = events.stream(PostAnalysisRequestedEvent.class).toList();

        // when
        update(postId, "이미지 설명 추가", PUBLIC);

        // then
        Job pending = job(postId);
        assertThat(skipped.status()).isEqualTo("SKIPPED");
        assertThat(requestsBeforeEdit).isEmpty();
        assertThat(pending.id()).isEqualTo(skipped.id());
        assertThat(pending.status()).isEqualTo("PENDING");
        assertThat(pending.nextRunAt()).isEqualTo(LocalDateTime.ofInstant(PUBLISHED_AT.plusSeconds(60), UTC));
    }

    @Test
    @DisplayName("이미지만 있는 비공개 글을 공개하면 AI 요청 없이 기본 카테고리를 지정한다.")
    void classifiesImageOnlyPostWhenItBecomesPublic(ApplicationEvents events) {
        // given
        var image = PostContentFixture.content(PostContentFixture.imageBlock(PostContentFixture.IMAGE_URL_A));
        long postId = posts.publish(new PostSaveCommand(blog.getSlug(), "이미지 글", image.getContent(), null,
                PRIVATE, null, null), writer.getId()).postId();
        Category privateCategory = postRepository.findById(postId).orElseThrow().getCategory();

        // when
        posts.update(new PostUpdateCommand(blog.getSlug(), "이미지 글", image.getContent(), null,
                PUBLIC, null, null, false), postId, writer.getId());

        // then
        var published = postRepository.findById(postId).orElseThrow();
        assertSoftly(softly -> {
            softly.assertThat(privateCategory).isEqualTo(UNCATEGORIZED);
            softly.assertThat(published.getCategory()).isEqualTo(DAILY);
            softly.assertThat(published.getCategorySource()).isEqualTo(AUTO);
            softly.assertThat(job(postId).status()).isEqualTo("SKIPPED");
            softly.assertThat(events.stream(PostAnalysisRequestedEvent.class)).isEmpty();
        });
    }

    @Test
    @DisplayName("연속 수정에도 최초 분류 기한이 유지되고 기한이 지나면 작업을 보존한 채 기본 분류를 지정한다.")
    void unlocksCategoryAtOriginalDeadlineWithAiDisabled() {
        // given
        long postId = publish(PUBLIC, null);
        Job job = job(postId);
        clock.fix(PUBLISHED_AT.plusSeconds(599));
        update(postId, "기한 직전에 수정한 본문", PUBLIC);
        fallback.checkClassificationDeadline(job.id());
        Category beforeDeadline = postRepository.findById(postId).orElseThrow().getCategory();
        clock.fix(PUBLISHED_AT.plusSeconds(600));

        // when
        fallback.checkClassificationDeadline(job.id());

        // then
        var published = postRepository.findById(postId).orElseThrow();
        assertSoftly(softly -> {
            softly.assertThat(beforeDeadline).isEqualTo(UNCATEGORIZED);
            softly.assertThat(published.getCategory()).isEqualTo(DAILY);
            softly.assertThat(published.getCategorySource()).isEqualTo(AUTO);
            softly.assertThat(job(postId).status()).isEqualTo("PENDING");
            softly.assertThat(jdbc.queryForObject("select count(*) from post_analysis where post_id = ?",
                    Long.class, postId)).isZero();
        });
    }

    @Test
    @DisplayName("이전 서버가 기한 없이 남긴 이미지 글 작업도 기본 분류로 복구한다.")
    void repairsSkippedJobWithoutDeadline() {
        // given
        var image = PostContentFixture.content(PostContentFixture.imageBlock(PostContentFixture.IMAGE_URL_A));
        long postId = posts.publish(new PostSaveCommand(blog.getSlug(), "이미지 글", image.getContent(), null,
                PUBLIC, null, null), writer.getId()).postId();
        jdbc.update("update post set category = 'UNCATEGORIZED' where id = ?", postId);
        var scheduler = new PostAnalysisFallbackScheduler(analysisJobs, fallback, clock);

        // when
        scheduler.recover();

        // then
        assertThat(postRepository.findById(postId).orElseThrow().getCategory()).isEqualTo(DAILY);
        assertThat(job(postId).status()).isEqualTo("SKIPPED");
    }

    @Test
    @DisplayName("미분류인 공개 글의 작업이 누락되면 다시 등록한다.")
    void repairsMissingJobOfUnclassifiedPost() {
        // given
        long postId = publish(PUBLIC, null);
        jdbc.update("delete from post_analysis_job where post_id = ?", postId);

        // when
        fallback.registerIfMissing(postId);

        // then
        assertThat(job(postId).status()).isEqualTo("PENDING");
    }

    @Test
    @DisplayName("공개 게시글을 삭제하면 대기 중인 분석 작업도 취소된다.")
    void cancelsJobOfDeletedPost() {
        // given
        long postId = publish(PUBLIC, null);

        // when
        posts.deletePublishedPost(postId, writer.getId());

        // then
        assertThat(job(postId).status()).isEqualTo("CANCELLED");
    }

    @Test
    @DisplayName("코로그를 삭제하면 해당 코로그 글의 작업만 취소된다.")
    void cancelsOnlyJobsForPostsOfDeletedColog() {
        // given
        Blog colog = blogs.saveAndFlush(BlogFixture.createPersistableColog(writer, "queue_team"));
        members.saveAndFlush(BlogMemberFixture.owner(colog, writer));
        long personalPost = publish(PUBLIC, null);
        long teamPost = posts.publish(new PostSaveCommand(colog.getSlug(), "팀 글", paragraph("함께 쓴 글"),
                null, PUBLIC, null, null), writer.getId()).postId();

        // when
        cologs.deleteColog(writer.getId(), colog.getSlug());

        // then
        assertThat(job(teamPost).status()).isEqualTo("CANCELLED");
        assertThat(job(personalPost).status()).isEqualTo("PENDING");
    }

    @Test
    @DisplayName("가져온 공개 일반 글은 기존 카테고리를 보존하고 분석 작업을 등록한다.")
    void queuesImportedPostWithItsOriginalCategory() {
        // given
        var command = new PostSaveCommand(blog.getSlug(), "가져온 글", paragraph("원문"), TECH, PUBLIC, null, null);

        // when
        long id = posts.publishImported(command, writer.getId(), PUBLISHED_AT).postId();

        // then
        assertThat(postRepository.findById(id).orElseThrow().getCategory()).isEqualTo(TECH);
        assertThat(job(id).status()).isEqualTo("PENDING");
    }

    @Test
    @Tag("mysql")
    @DisplayName("두 본문 수정이 경합해도 커밋된 최종 본문과 일치하는 작업 하나만 저장된다.")
    void concurrentEditsLeaveOneJobForCommittedContent() throws Exception {
        // given
        long postId = publish(PUBLIC, null);
        Job initial = job(postId);
        var keywordCountBeforeEdits = jdbc.queryForObject(
                "select count(*) from post_search_keyword where post_id = ?", Long.class, postId);
        CyclicBarrier start = new CyclicBarrier(2);

        // when
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                update(postId, "첫 동시 수정", PUBLIC);
                return null;
            });
            var second = executor.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                update(postId, "다른 동시 수정", PUBLIC);
                return null;
            });
            first.get(10, TimeUnit.SECONDS);
            second.get(10, TimeUnit.SECONDS);
        }

        // then
        Job latest = job(postId);
        var committedBody = postRepository.findById(postId).orElseThrow().getContent();
        assertThat(keywordCountBeforeEdits).isZero();
        assertThat(latest.generation()).isEqualTo(initial.generation() + 2);
        assertThat(latest.hash()).isEqualTo(PostAnalysisInput.from(committedBody).hash());
    }

    private ObjectNode publicPostRequest(JsonNode content) {
        var request = mapper.createObjectNode().put("slug", blog.getSlug()).put("title", "제목").put("visibility", "PUBLIC");
        request.set("content", content);
        return request;
    }

    private long publish(PostVisibility visibility, Category submittedCategory) {
        return posts.publish(new PostSaveCommand(blog.getSlug(), "제목", paragraph("발행 본문"),
                submittedCategory, visibility, null, null), writer.getId()).postId();
    }

    private void update(long postId, String text, PostVisibility visibility) {
        posts.update(new PostUpdateCommand(blog.getSlug(), "수정 제목", paragraph(text), UNCATEGORIZED,
                visibility, null, null), postId, writer.getId());
    }

    private JsonNode paragraph(String text) {
        return PostContentFixture.content(PostContentFixture.paragraph(text)).getContent();
    }

    private Job job(long postId) {
        List<Job> jobs = jobs(postId);
        assertThat(jobs).hasSize(1);
        return jobs.getFirst();
    }

    private List<Job> jobs(long postId) {
        return jdbc.query("""
                select id, status, generation, next_run_at, content_hash
                from post_analysis_job where post_id = ?
                """, (rs, row) -> new Job(rs.getLong("id"), rs.getString("status"), rs.getLong("generation"),
                rs.getObject("next_run_at", LocalDateTime.class), rs.getString("content_hash")), postId);
    }

    private record Job(long id, String status, long generation, LocalDateTime nextRunAt, String hash) {
    }
}
