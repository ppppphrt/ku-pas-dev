BEGIN;

CREATE EXTENSION IF NOT EXISTS vector;
CREATE SCHEMA IF NOT EXISTS catalog;

CREATE TABLE IF NOT EXISTS catalog.course_embedding (
    index_key text NOT NULL CHECK (length(index_key) = 64),
    subject_code text NOT NULL,
    embedding vector(384) NOT NULL,
    PRIMARY KEY (index_key, subject_code)
);

REVOKE ALL ON catalog.course_embedding FROM PUBLIC;

COMMIT;
