package kr.rilog.domain.post.analysis;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpMethod;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.net.URI;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

@ExtendWith(OutputCaptureExtension.class)
class PostAnalysisConfigurationAlertTest {

    private static final URI WEBHOOK = URI.create("https://hooks.example.test/secret-test-url");
    private final RestClient.Builder client = RestClient.builder();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(client).build();

    @Test
    @DisplayName("운영 웹훅에 설정 오류와 작업 ID를 전송한다.")
    void sendsConfigurationFailureToOperations() {
        // given
        server.expect(requestTo(WEBHOOK)).andExpect(method(HttpMethod.POST))
                .andExpect(jsonPath("$.text").value(containsString("작업 ID 17, 오류 GEMINI_HTTP_403")))
                .andRespond(withSuccess());
        var alert = new PostAnalysisConfigurationAlert(client.build(), WEBHOOK);

        // when
        alert.notifyOperations(17L, "GEMINI_HTTP_403");

        // then
        server.verify();
    }

    @Test
    @DisplayName("운영 웹훅 전송에 실패하면 비밀 URL과 응답을 제외한 오류 로그를 남긴다.")
    void recordsDeliveryFailureWithoutWebhookSecrets(CapturedOutput output) {
        // given
        server.expect(requestTo(WEBHOOK)).andRespond(withServerError().body("private response detail"));
        var alert = new PostAnalysisConfigurationAlert(client.build(), WEBHOOK);

        // when
        alert.notifyOperations(17L, "GEMINI_API_KEY_INVALID");

        // then
        assertThat(output.getAll())
                .contains("event=post_analysis_configuration_blocked jobId=17 reason=GEMINI_API_KEY_INVALID")
                .contains("event=post_analysis_alert_delivery_failed jobId=17")
                .doesNotContain("secret-test-url", "private response detail");
    }
}
