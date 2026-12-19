package kr.rilog.domain.post.analysis;

import java.time.Duration;

public final class PostAnalysisCallException extends RuntimeException {

    public enum Kind {
        TRANSIENT, INVALID_RESPONSE, PROVIDER_UNAVAILABLE, PROVIDER_CONFIGURATION_ERROR, PERMANENT
    }

    private final Kind kind;
    private final Duration retryAfter;

    public PostAnalysisCallException(Kind kind, String reason) {
        this(kind, reason, null);
    }

    public PostAnalysisCallException(Kind kind, String reason, Duration retryAfter) {
        super(reason);
        this.kind = kind;
        this.retryAfter = retryAfter;
    }

    public Kind kind() {
        return kind;
    }

    public String reason() {
        return getMessage();
    }

    public Duration retryAfter() {
        return retryAfter;
    }
}
