package kr.rilog.domain.post.analysis;

import kr.rilog.global.logging.MdcTaskDecorator;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.web.client.RestClient;

import java.net.URI;
import java.time.Clock;
import java.time.Duration;

import static kr.rilog.domain.post.analysis.PostAnalysisCallException.Kind.PROVIDER_CONFIGURATION_ERROR;

@Slf4j
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "post.analysis.enabled", havingValue = "true")
public class PostAnalysisWorkerConfiguration {

    @Bean
    public PostAnalysisClient postAnalysisClient(
            @Value("${post.analysis.gemini.api-key}") String apiKey,
            @Value("${post.analysis.gemini.model}") String model,
            Clock clock
    ) {
        if (apiKey.isBlank()) {
            return unavailableClient("GEMINI_KEY_MISSING");
        }
        var requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(Duration.ofSeconds(3));
        requestFactory.setReadTimeout(Duration.ofSeconds(20));
        RestClient restClient = RestClient.builder()
                .baseUrl("https://generativelanguage.googleapis.com")
                .requestFactory(requestFactory)
                .build();
        try {
            return new GeminiPostAnalysisClient(restClient, apiKey.strip(), model.strip(), clock);
        } catch (IllegalArgumentException invalidConfig) {
            return unavailableClient("GEMINI_CONFIGURATION_INVALID");
        }
    }

    private PostAnalysisClient unavailableClient(String reason) {
        log.warn("event=post_analysis_gemini_unavailable reason={}", reason);
        return text -> {
            throw new PostAnalysisCallException(PROVIDER_CONFIGURATION_ERROR, reason);
        };
    }

    @Bean
    public PostAnalysisConfigurationAlert postAnalysisConfigurationAlert(
            @Value("${post.analysis.alert-webhook-url}") String webhookUrl
    ) {
        var requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(Duration.ofSeconds(2));
        requestFactory.setReadTimeout(Duration.ofSeconds(3));
        return new PostAnalysisConfigurationAlert(
                RestClient.builder().requestFactory(requestFactory).build(), parseAlertWebhook(webhookUrl));
    }

    private URI parseAlertWebhook(String webhookUrl) {
        if (webhookUrl.isBlank()) {
            return null;
        }
        try {
            URI webhook = URI.create(webhookUrl.strip());
            if ("https".equalsIgnoreCase(webhook.getScheme()) && webhook.getHost() != null) {
                return webhook;
            }
        } catch (IllegalArgumentException invalidUrl) {
            // 웹훅 URL은 토큰을 포함하므로 원문을 로그에 남기지 않는다.
        }
        log.error("event=post_analysis_alert_webhook_invalid");
        return null;
    }

    @Bean
    public ThreadPoolTaskExecutor postAnalysisExecutor() {
        var executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setQueueCapacity(16);
        executor.setThreadNamePrefix("post-analysis-");
        executor.setTaskDecorator(new MdcTaskDecorator());
        return executor;
    }
}
