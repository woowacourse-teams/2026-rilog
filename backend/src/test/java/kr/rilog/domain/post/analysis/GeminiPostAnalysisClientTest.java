package kr.rilog.domain.post.analysis;

import kr.rilog.domain.post.entity.enums.Category;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.json.JsonMapper;

import java.net.SocketTimeoutException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.INVALID_RESPONSE;
import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.PERMANENT;
import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.PROVIDER_CONFIGURATION_ERROR;
import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.TRANSIENT;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class GeminiPostAnalysisClientTest {

    private static final String HOST = "https://gemini.example.test";
    private static final String MODEL = "gemini-3.1-flash-lite";
    private static final String ENDPOINT = HOST + "/v1beta/models/" + MODEL + ":generateContent";
    private static final String API_KEY = "gemini-test-key";
    private static final String ARTICLE = "Caffeine 캐시 구현과 부하 테스트";
    private static final Instant NOW = Instant.parse("2026-12-17T05:00:00Z");
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final RestClient.Builder restClient = RestClient.builder().baseUrl(HOST);
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(restClient).build();
    private final GeminiPostAnalysisClient gemini = new GeminiPostAnalysisClient(
            restClient.build(), API_KEY, MODEL, Clock.fixed(NOW, ZoneOffset.UTC)
    );

    @Test
    @DisplayName("글 본문 한 건을 구조화 요청으로 보내고 분석 결과와 키워드를 정규화한다.")
    void analyzesWithOneStructuredRequest() {
        // given
        server.expect(requestTo(ENDPOINT))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("x-goog-api-key", API_KEY))
                .andExpect(jsonPath("$.contents.length()").value(1))
                .andExpect(jsonPath("$.contents[0].parts[0].text").value(ARTICLE))
                .andExpect(jsonPath("$.generationConfig.responseMimeType").value("application/json"))
                .andExpect(jsonPath("$.generationConfig.responseJsonSchema.properties.slopScore.type").value("integer"))
                .andExpect(jsonPath("$.generationConfig.responseJsonSchema.required")
                        .value(hasItem("slopScore")))
                .andExpect(jsonPath("$.generationConfig.responseJsonSchema.properties.keywords.maxItems").value(5))
                .andRespond(withSuccess(response(scoreJson(
                        "4", "[\" C++ \", \"c++\", \" C# \", \"Node.js\", \" 부하   테스트 \", \"카페인\", \"초과\"]"
                )), MediaType.APPLICATION_JSON));

        // when
        var result = gemini.analyze(ARTICLE);

        // then
        assertThat(result).isEqualTo(new PostAnalysisResult(
                Category.TECH, 4, 3, 2, 1, List.of("c++", "c#", "node.js", "부하 테스트", "카페인"),
                "gemini-3.1-flash-lite-verified"
        ));
        assertThat(result.qualityScore()).isEqualTo(75);
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 3, 4})
    @DisplayName("정보와 근거와 관찰이 모두 없으면 군더더기 정도와 관계없이 품질 점수가 0점이다.")
    void givesZeroToEmptyContent(int slopScore) {
        // given
        String scores = """
                {"recommendedCategory":"DAILY","informationDensity":0,"specificity":0,
                 "originality":0,"slopScore":%d,"keywords":[]}
                """.formatted(slopScore);
        server.expect(requestTo(ENDPOINT)).andRespond(withSuccess(response(scores), MediaType.APPLICATION_JSON));

        // when
        var result = gemini.analyze("안녕하세요. 리로그 시작합니다!");

        // then
        assertThat(result.qualityScore()).isZero();
    }

    @ParameterizedTest
    @CsvSource({"0, 31", "4, 6"})
    @DisplayName("구체적인 경험이 한 가지라도 있으면 일반 산식으로 감점과 반올림을 적용한다.")
    void scoresBriefObservation(int slopScore, int expected) {
        // given
        String scores = """
                {"recommendedCategory":"TECH","informationDensity":0,"specificity":1,
                 "originality":0,"slopScore":%d,"keywords":[]}
                """.formatted(slopScore);
        server.expect(requestTo(ENDPOINT)).andRespond(withSuccess(response(scores), MediaType.APPLICATION_JSON));

        // when
        var result = gemini.analyze("캐시 적용 후 쿼리가 10회에서 1회로 줄었다.");

        // then
        assertThat(result.qualityScore()).isEqualTo(expected);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "1.5", "-1", "5"})
    @DisplayName("감점 값이 누락되거나 유효한 정수가 아니면 분석 결과를 거절한다.")
    void rejectsInvalidSlopScore(String score) {
        // given
        String field = score.isEmpty() ? "" : "\"slopScore\":" + score + ",";
        String scores = """
                {"recommendedCategory":"TECH","informationDensity":0,"specificity":0,
                 "originality":0,%s"keywords":[]}
                """.formatted(field);
        server.expect(requestTo(ENDPOINT)).andRespond(withSuccess(response(scores), MediaType.APPLICATION_JSON));

        // when
        var failure = catchThrowableOfType(PostAnalysisCallException.class, () -> gemini.analyze(ARTICLE));

        // then
        assertThat(failure.kind()).isEqualTo(INVALID_RESPONSE);
    }

    @ParameterizedTest
    @ValueSource(strings = {"4.0", "\"4\"", "5", "null", "4294967296"})
    @DisplayName("품질 점수가 0부터 4까지의 정수가 아니면 결과를 거절한다.")
    void rejectsInvalidScore(String serializedScore) {
        // given
        server.expect(requestTo(ENDPOINT)).andRespond(
                withSuccess(response(scoreJson(serializedScore, "[]")), MediaType.APPLICATION_JSON)
        );

        // when
        var failure = catchThrowableOfType(PostAnalysisCallException.class, () -> gemini.analyze(ARTICLE));

        // then
        assertThat(failure.kind()).isEqualTo(INVALID_RESPONSE);
    }

    @ParameterizedTest
    @ValueSource(strings = {"null", "[null]", "{}", "[123]"})
    @DisplayName("검색 키워드가 문자열 배열이 아니면 결과를 거절한다.")
    void rejectsMalformedKeywords(String serializedKeywords) {
        // given
        server.expect(requestTo(ENDPOINT)).andRespond(
                withSuccess(response(scoreJson("4", serializedKeywords)), MediaType.APPLICATION_JSON)
        );

        // when
        var failure = catchThrowableOfType(PostAnalysisCallException.class, () -> gemini.analyze(ARTICLE));

        // then
        assertThat(failure.kind()).isEqualTo(INVALID_RESPONSE);
    }

    @ParameterizedTest
    @CsvSource(value = {
            "429|120|120|PROVIDER_UNAVAILABLE",
            "503|Thu, 17 Dec 2026 05:02:00 GMT|120|PROVIDER_UNAVAILABLE",
            "408|120|120|TRANSIENT",
            "502|9223372036854775807|604800|TRANSIENT"
    }, delimiter = '|')
    @DisplayName("일시 오류와 공급자 장애에 재시도 간격을 적용하며 상한은 7일이다.")
    void respectsRetryAfter(int status, String retryAfter, long expectedSeconds,
                            PostAnalysisCallException.Kind expectedKind) {
        // given
        server.expect(requestTo(ENDPOINT)).andRespond(withStatus(HttpStatus.valueOf(status))
                .header(HttpHeaders.RETRY_AFTER, retryAfter).body("sensitive provider response"));

        // when
        var failure = catchThrowableOfType(PostAnalysisCallException.class, () -> gemini.analyze(ARTICLE));

        // then
        assertThat(failure.kind()).isEqualTo(expectedKind);
        assertThat(failure.retryAfter()).isEqualTo(Duration.ofSeconds(expectedSeconds));
        assertThat(failure).hasMessage("GEMINI_HTTP_" + status).hasNoCause();
    }

    @Test
    @DisplayName("Gemini가 키 오류를 400으로 반환해도 공급자 설정 오류로 분류한다.")
    void detectsInvalidKey() {
        // given
        server.expect(requestTo(ENDPOINT)).andRespond(withStatus(HttpStatus.BAD_REQUEST)
                .contentType(MediaType.APPLICATION_JSON)
                .body("""
                        {"error":{"details":[{"reason":"API_KEY_INVALID"}],"message":"private credential detail"}}
                        """));

        // when
        var failure = catchThrowableOfType(PostAnalysisCallException.class, () -> gemini.analyze(ARTICLE));

        // then
        assertThat(failure.kind()).isEqualTo(PROVIDER_CONFIGURATION_ERROR);
        assertThat(failure).hasMessage("GEMINI_API_KEY_INVALID").hasNoCause();
    }

    @ParameterizedTest
    @ValueSource(ints = {401, 403})
    @DisplayName("Gemini가 요청의 인증이나 권한을 거절하면 공급자 설정 오류로 분류한다.")
    void detectsAuthenticationOrAuthorizationFailure(int status) {
        // given
        server.expect(requestTo(ENDPOINT)).andRespond(withStatus(HttpStatus.valueOf(status))
                .body("private provider response"));

        // when
        var failure = catchThrowableOfType(PostAnalysisCallException.class, () -> gemini.analyze(ARTICLE));

        // then
        assertThat(failure.kind()).isEqualTo(PROVIDER_CONFIGURATION_ERROR);
        assertThat(failure).hasMessage("GEMINI_HTTP_" + status).hasNoCause();
    }

    @Test
    @DisplayName("키 오류가 아닌 400 응답은 해당 요청의 영구 오류로 분류한다.")
    void detectsInvalidRequest() {
        // given
        server.expect(requestTo(ENDPOINT)).andRespond(withStatus(HttpStatus.BAD_REQUEST)
                .contentType(MediaType.APPLICATION_JSON)
                .body("""
                        {"error":{"details":[{"reason":"INVALID_ARGUMENT"}],"message":"private request detail"}}
                        """));

        // when
        var failure = catchThrowableOfType(PostAnalysisCallException.class, () -> gemini.analyze(ARTICLE));

        // then
        assertThat(failure.kind()).isEqualTo(PERMANENT);
        assertThat(failure).hasMessage("GEMINI_HTTP_400").hasNoCause();
    }

    @Test
    @DisplayName("연결 타임아웃은 외부 예외의 세부 정보 없이 재시도할 수 있게 반환한다.")
    void handlesConnectionTimeout() {
        // given
        server.expect(requestTo(ENDPOINT)).andRespond(withException(new SocketTimeoutException("private timeout detail")));

        // when
        var failure = catchThrowableOfType(PostAnalysisCallException.class, () -> gemini.analyze(ARTICLE));

        // then
        assertThat(failure.kind()).isEqualTo(TRANSIENT);
        assertThat(failure).hasMessage("GEMINI_TRANSPORT_ERROR").hasNoCause();
    }

    private static String response(String result) {
        return JSON.writeValueAsString(Map.of(
                "modelVersion", "gemini-3.1-flash-lite-verified",
                "candidates", List.of(Map.of(
                        "finishReason", "STOP",
                        "content", Map.of("parts", List.of(Map.of("text", result)))
                ))
        ));
    }

    private static String scoreJson(String informationDensity, String keywords) {
        return """
                {"recommendedCategory":"TECH","informationDensity":%s,"specificity":3,
                 "originality":2,"slopScore":1,"keywords":%s}
                """.formatted(informationDensity, keywords);
    }
}
