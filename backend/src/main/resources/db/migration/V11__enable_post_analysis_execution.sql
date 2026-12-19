ALTER TABLE post_analysis_job ADD COLUMN classification_deadline_at DATETIME(6);
ALTER TABLE post_analysis_job ADD COLUMN last_failure_reason VARCHAR(80);
ALTER TABLE post_analysis_job ADD COLUMN last_failed_at DATETIME(6);

CREATE INDEX idx_post_analysis_job_classification_deadline ON post_analysis_job (classification_deadline_at);

ALTER TABLE post_search_keyword ADD COLUMN created_at DATETIME(6);
ALTER TABLE post_search_keyword ADD COLUMN updated_at DATETIME(6);
ALTER TABLE post_search_keyword ADD COLUMN deleted_at DATETIME(6);

-- Java의 키워드 중복 제거와 MySQL의 키 비교 기준을 일치시킨다.
/*!80000 ALTER TABLE post_search_keyword
    MODIFY COLUMN keyword VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL */;
