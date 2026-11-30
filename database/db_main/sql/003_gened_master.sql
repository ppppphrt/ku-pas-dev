-- General Education course catalogue imported from source workbook.
-- Catalogue master != a confirmed offering for any semester.
CREATE SCHEMA IF NOT EXISTS gened;
CREATE TABLE IF NOT EXISTS gened.source_batches (
  sha256 char(64) PRIMARY KEY,
  filename text NOT NULL,
  total_rows integer NOT NULL CHECK (total_rows > 0),
  review_status text NOT NULL DEFAULT 'pending_review'
    CHECK (review_status IN ('pending_review','approved','rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gened.course_versions (
  source_sha char(64) NOT NULL REFERENCES gened.source_batches(sha256),
  source_row integer NOT NULL CHECK(source_row >= 2),
  csubject_id bigint NOT NULL,
  subject_code text NOT NULL,
  subject_name_th text NOT NULL,
  subject_name_en text NOT NULL,
  start_year smallint NOT NULL,
  teacher_code text NOT NULL,
  competency_ids text NOT NULL,
  comp_weights text NOT NULL,
  gelo_ids text NOT NULL,
  qa_status text NOT NULL CHECK(qa_status IN ('valid','review_required')),
  qa_note text,
  PRIMARY KEY (source_sha, csubject_id),
  UNIQUE(source_sha, subject_code),
  UNIQUE(source_sha, source_row)
);
CREATE INDEX IF NOT EXISTS gened_codes_idx ON gened.course_versions(subject_code,start_year);
-- Retain every raw/versioned batch. No automatic publication.
CREATE OR REPLACE VIEW gened.review_candidates AS
  SELECT c.*, b.filename, b.review_status, b.imported_at
  FROM gened.course_versions c
  JOIN gened.source_batches b ON b.sha256 = c.source_sha;
CREATE OR REPLACE VIEW gened.approved_course_master AS
  SELECT c.*, b.reviewed_at
  FROM gened.course_versions c
  JOIN gened.source_batches b ON b.sha256 = c.source_sha
  WHERE b.review_status='approved' AND c.qa_status='valid'
    AND NOT EXISTS (
      SELECT 1 FROM gened.course_versions c2
      JOIN gened.source_batches b2 ON b2.sha256=c2.source_sha
      WHERE c2.subject_code=c.subject_code AND b2.review_status='approved' AND c2.qa_status='valid'
      AND (b2.reviewed_at,c2.source_sha) > (b.reviewed_at,c.source_sha)
    );
REVOKE ALL ON SCHEMA gened FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA gened FROM PUBLIC;
-- Course is a catalogue record: no semester, section, seat, campus or schedule is inferred.
