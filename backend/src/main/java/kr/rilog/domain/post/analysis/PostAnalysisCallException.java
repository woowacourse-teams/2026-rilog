package kr.rilog.domain.post.analysis;

import java.time.Duration;

final class PostAnalysisCallException extends RuntimeException {

    enum Kind {
        TRANSIENT, INVALID_RESPONSE, PROVIDER_UNAVAILABLE, PROVIDER_CONFIGURATION_ERROR, PERMANENT
    }

    private final Kind kind;
    private final Duration retryAfter;

    PostAnalysisCallException(Kind kind, String reason) {
        this(kind, reason, null);
    }

    PostAnalysisCallException(Kind kind, String reason, Duration retryAfter) {
        super(reason);
        this.kind = kind;
        this.retryAfter = retryAfter;
    }

    Kind kind() {
        return kind;
    }

    String reason() {
        return getMessage();
    }

    Duration retryAfter() {
        return retryAfter;
    }
}
