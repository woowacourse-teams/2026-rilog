package kr.rilog.domain.post.analysis;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static kr.rilog.domain.post.analysis.PostAnalysisStatus.PENDING;
import static org.assertj.core.api.Assertions.assertThat;

class PostAnalysisJobTest {

    @Test
    @DisplayName("취소는 기존 작업 세대를 한 번만 무효화하고 같은 본문의 재공개를 허용한다.")
    void cancellingAgainDoesNotAdvanceGenerationOrSuppressRepublication() {
        // given
        PostAnalysisJob job = new PostAnalysisJob(23L);
        job.replaceInput("a".repeat(64), 1, PENDING, LocalDateTime.of(2026, 12, 12, 15, 0));
        long firstGeneration = job.getGeneration();

        // when
        job.cancel();
        job.cancel();

        // then
        assertThat(job.getGeneration()).isEqualTo(firstGeneration + 1);
        assertThat(job.getNextRunAt()).isNull();
        assertThat(job.retainsInput("a".repeat(64), 1)).isFalse();
    }

    @Test
    @DisplayName("같은 본문이라도 분석 버전이 바뀌면 기존 작업을 재사용하지 않는다.")
    void doesNotReuseWorkForAnotherAnalysisVersion() {
        // given
        PostAnalysisJob job = new PostAnalysisJob(23L);
        String hash = "a".repeat(64);
        job.replaceInput(hash, 1, PENDING, LocalDateTime.of(2026, 12, 12, 15, 0));

        // when
        boolean retainsSameVersion = job.retainsInput(hash, 1);
        boolean retainsNewVersion = job.retainsInput(hash, 2);

        // then
        assertThat(retainsSameVersion).isTrue();
        assertThat(retainsNewVersion).isFalse();
    }
}
