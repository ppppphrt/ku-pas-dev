-- psql -v reader=ku_pas_catalog_reader -f ops/grant_catalog_reader.sql
-- Run as the table owner. The reader is a dedicated login supplied by the DB administrator.
BEGIN;
GRANT USAGE ON SCHEMA ingestion, catalog, gened TO :"reader";
GRANT SELECT (sha256, completed_at, source_name, academic_term) ON ingestion.batches TO :"reader";
GRANT SELECT ON catalog.subjects, catalog.sections, catalog.schedules TO :"reader";
GRANT SELECT (subject_code, subject_name_th, subject_name_en, competency_ids, comp_weights, reviewed_at)
    ON gened.approved_course_master TO :"reader";
COMMIT;
