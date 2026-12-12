package kr.rilog.domain.post.service;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("post.analysis")
public record PostAnalysisProperties(boolean enabled) {
}
