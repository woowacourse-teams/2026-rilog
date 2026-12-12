package kr.rilog.domain.post.analysis;

import kr.rilog.domain.auth.application.GlobalRole;
import kr.rilog.domain.auth.application.port.token.AccessTokenProvider;
import kr.rilog.support.ServiceSupport;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
class PostAnalysisDisabledWebIntegrationTest extends ServiceSupport {

    @Autowired private WebApplicationContext context;
    @Autowired private AccessTokenProvider tokens;

    @Test
    @DisplayName("자동 분류 기본 설정에서는 카테고리를 생략한 발행 요청에 기존 필수 입력 오류를 반환한다.")
    void rejectsMissingCategoryOnLegacyPublication() throws Exception {
        // given
        var mvc = MockMvcBuilders.webAppContextSetup(context).build();
        String token = tokens.issue(1L, GlobalRole.USER, "writer").value();

        // when
        var result = mvc.perform(post("/v1/posts").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                               {"slug":"writer","title":"제목","content":[],"visibility":"PUBLIC"}
                                """));

        // then
        result.andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("REQUEST_VALIDATION_FAILED"))
                .andExpect(jsonPath("$.invalidParams[0].name").value("category"));
    }
}
