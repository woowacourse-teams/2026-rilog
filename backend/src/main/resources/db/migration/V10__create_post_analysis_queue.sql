ALTER TABLE post MODIFY COLUMN category ENUM ('DAILY', 'RETROSPECT', 'TECH', 'UNCATEGORIZED') NULL;
ALTER TABLE post ADD COLUMN category_source ENUM ('AUTO', 'MANUAL') NOT NULL DEFAULT 'MANUAL';

CREATE TABLE post_analysis_job
(
    id               BIGINT AUTO_INCREMENT PRIMARY KEY,
    post_id          BIGINT NOT NULL,
    status           ENUM ('PENDING', 'PROCESSING', 'RETRY_WAIT', 'COMPLETED', 'REVIEW_REQUIRED', 'CANCELLED', 'SKIPPED') NOT NULL,
    content_hash     VARCHAR(64) NOT NULL,
    analysis_version INT NOT NULL,
    generation       BIGINT NOT NULL,
    next_run_at      DATETIME(6),
    retry_count      INT NOT NULL,
    lease_until      DATETIME(6),
    claim_token      VARCHAR(36),
    CONSTRAINT uq_post_analysis_job_post UNIQUE (post_id),
    CONSTRAINT fk_post_analysis_job_post FOREIGN KEY (post_id) REFERENCES post (id) ON DELETE CASCADE
);
CREATE INDEX idx_post_analysis_job_due ON post_analysis_job (status, next_run_at);
CREATE INDEX idx_post_analysis_job_lease ON post_analysis_job (status, lease_until);

CREATE TABLE post_analysis
(
    post_id              BIGINT PRIMARY KEY,
    content_hash         VARCHAR(64) NOT NULL,
    analysis_version     INT NOT NULL,
    recommended_category ENUM ('TECH', 'DAILY', 'RETROSPECT') NOT NULL,
    information_density  INT NOT NULL,
    specificity          INT NOT NULL,
    originality          INT NOT NULL,
    repetition           INT NOT NULL,
    quality_score        INT NOT NULL,
    model_name           VARCHAR(100) NOT NULL,
    analyzed_at          DATETIME(6) NOT NULL,
    CONSTRAINT fk_post_analysis_post FOREIGN KEY (post_id) REFERENCES post (id) ON DELETE CASCADE
);

CREATE TABLE post_search_keyword
(
    post_id BIGINT NOT NULL,
    keyword VARCHAR(100) NOT NULL,
    PRIMARY KEY (post_id, keyword),
    CONSTRAINT fk_post_search_keyword_post FOREIGN KEY (post_id) REFERENCES post (id) ON DELETE CASCADE
);
CREATE INDEX idx_post_search_keyword_post ON post_search_keyword (keyword, post_id);
