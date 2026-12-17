package kr.rilog.domain.post.view;

import kr.rilog.domain.post.exception.PostException;

import java.time.Clock;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

import static kr.rilog.domain.post.exception.PostErrorInformation.POST_VIEW_COUNT_LIMIT_EXCEEDED;

public final class PostViewCounter {

    static final long MAX_VIEW_COUNT = 9_007_199_254_740_991L;

    private final long postId;
    private final ElapsedTimeSource timeSource;
    private final Clock clock;
    private final ViewPolicy policy;
    private final ViewerRecordStore viewerRecordStore;
    private final Object lock = new Object();
    private long confirmedCount;
    private long pendingDelta;
    private ViewFlushBatch inFlightBatch;

    PostViewCounter(long postId, long confirmedCount, ElapsedTimeSource timeSource, Clock clock, ViewPolicy policy) {
        this(postId, confirmedCount, timeSource, clock, policy, new QueueViewerRecordStore(timeSource));
    }

    PostViewCounter(long postId, long confirmedCount, ElapsedTimeSource timeSource, Clock clock, ViewPolicy policy, ViewerRecordStore viewerRecordStore) {
        this.postId = postId;
        this.confirmedCount = confirmedCount;
        this.timeSource = timeSource;
        this.clock = clock;
        this.policy = policy;
        this.viewerRecordStore = Objects.requireNonNull(viewerRecordStore);
    }

    ViewResult recordView(ViewerIdentity viewer) {
        Objects.requireNonNull(viewer, "독자 식별자가 필요합니다.");
        synchronized (lock) {
            long now = timeSource.readNanos();
            viewerRecordStore.cleanupExpired(now);
            Long lastAccepted = viewerRecordStore.lastAcceptedTick(viewer);
            if (lastAccepted != null && !policy.canAccept(lastAccepted, now)) {
                return new ViewResult(false, currentCountLocked());
            }
            if (currentCountLocked() >= MAX_VIEW_COUNT) {
                throw new PostException(POST_VIEW_COUNT_LIMIT_EXCEEDED);
            }
            viewerRecordStore.recordAccepted(viewer, now);
            pendingDelta++;
            return new ViewResult(true, currentCountLocked());
        }
    }

    public long currentCount() {
        synchronized (lock) {
            return currentCountLocked();
        }
    }

    public Optional<ViewFlushBatch> prepareFlush() {
        synchronized (lock) {
            if (inFlightBatch != null) {
                return Optional.of(inFlightBatch);
            }
            if (pendingDelta == 0) {
                return Optional.empty();
            }
            inFlightBatch = new ViewFlushBatch(UUID.randomUUID(), postId, pendingDelta, clock.instant());
            pendingDelta = 0;
            return Optional.of(inFlightBatch);
        }
    }

    // DB 반영이 확인된 배치만 완료한다. 실패/결과 불명확 시 호출하지 않는다.
    public void completeFlush(UUID batchId) {
        Objects.requireNonNull(batchId, "완료할 배치 ID가 필요합니다.");
        synchronized (lock) {
            if (inFlightBatch != null && inFlightBatch.batchId().equals(batchId)) {
                confirmedCount += inFlightBatch.delta();
                inFlightBatch = null;
            }
        }
    }

    private long currentCountLocked() {
        return confirmedCount + pendingDelta + (inFlightBatch == null ? 0 : inFlightBatch.delta());
    }
}
