package kr.rilog.domain.post.analysis;

import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.net.URI;
import java.util.Map;

@Slf4j
class PostAnalysisConfigurationAlert {

    private final RestClient client;
    private final URI webhook;

    PostAnalysisConfigurationAlert(RestClient client, URI webhook) {
        this.client = client;
        this.webhook = webhook;
    }

    void notifyOperations(Long jobId, String reason) {
        log.error("event=post_analysis_configuration_blocked jobId={} reason={}", jobId, reason);
        if (webhook == null) {
            return;
        }

        String message = """
                리로그 게시글 AI 분석 중단
                작업 ID %d, 오류 %s
                Gemini 키와 권한을 확인한 뒤 백엔드를 재시작하면 대기 작업을 다시 처리합니다.
                """.formatted(jobId, reason);
        try {
            client.post().uri(webhook)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("text", message))
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientException failure) {
            // 예외에 비밀 웹훅 URL이나 공급자 응답이 포함될 수 있다.
            log.error("event=post_analysis_alert_delivery_failed jobId={} exceptionType={}",
                    jobId, failure.getClass().getSimpleName());
        }
    }
}
