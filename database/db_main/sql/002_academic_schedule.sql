-- Academic schedule canonical schema proposal. No real persons or enrollment source imported.
-- Apply only after registrar data steward approves source ownership and term/version contracts.
CREATE SCHEMA IF NOT EXISTS academic_schedule;
CREATE TABLE academic_schedule.terms(
 term_id text PRIMARY KEY,
 campus_code text NOT NULL,
 starts_on date NOT NULL,
 ends_on date NOT NULL,
 source_hash text NOT NULL,
 approved_at timestamptz,
 CHECK (starts_on <= ends_on)
);
CREATE TABLE academic_schedule.courses(
 course_id text PRIMARY KEY,
 title_th text NOT NULL,
 credits numeric(4,1),
 source_hash text NOT NULL
);
CREATE TABLE academic_schedule.sections(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 source_section_id text NOT NULL,
 term_id text NOT NULL REFERENCES academic_schedule.terms(term_id),
 course_id text NOT NULL REFERENCES academic_schedule.courses(course_id),
 campus_code text NOT NULL,
 modality text NOT NULL DEFAULT 'onsite' CHECK(modality IN ('onsite','online','hybrid')),
 status text NOT NULL CHECK(status IN ('draft','approved','cancelled')),
 source_hash text NOT NULL,
 UNIQUE(source_section_id,term_id)
);
CREATE TABLE academic_schedule.meetings(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 section_id bigint NOT NULL REFERENCES academic_schedule.sections(id),
 weekday smallint NOT NULL CHECK(weekday BETWEEN 1 AND 7),
 starts_at time NOT NULL,
 ends_at time NOT NULL,
 starts_on date NOT NULL,
 ends_on date NOT NULL,
 week_pattern text NOT NULL DEFAULT 'all' CHECK(week_pattern IN ('all','odd','even')),
 location_code text,
 source_hash text NOT NULL,
 CHECK(starts_at < ends_at),
 CHECK(starts_on <= ends_on)
);
CREATE TABLE academic_schedule.exceptions(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 meeting_id bigint NOT NULL REFERENCES academic_schedule.meetings(id),
 affected_date date NOT NULL,
 status text NOT NULL CHECK(status IN ('cancelled','moved')),
 replacement_starts_at time,
 replacement_ends_at time,
 replacement_location text,
 approved_by text NOT NULL,
 approved_at timestamptz NOT NULL,
 reason text NOT NULL
);
CREATE TABLE academic_schedule.teaching_assignments(
 section_id bigint NOT NULL REFERENCES academic_schedule.sections(id),
 lecturer_external_ref text NOT NULL,
 assigned_role text NOT NULL CHECK(assigned_role IN ('lead','co_lecturer','assistant')),
 source_hash text NOT NULL,
 PRIMARY KEY(section_id,lecturer_external_ref)
);
-- Source enrollment keys are sensitive; keep them in the restricted schema and do not expose to public reader.
CREATE TABLE restricted.schedule_enrollments(
 external_student_ref text NOT NULL,
 section_id bigint NOT NULL REFERENCES academic_schedule.sections(id),
 enrollment_status text NOT NULL CHECK(enrollment_status IN ('enrolled','dropped','waitlisted')),
 source_hash text NOT NULL,
 PRIMARY KEY(external_student_ref,section_id)
);
CREATE INDEX ON academic_schedule.sections(term_id,campus_code,status);
CREATE INDEX ON academic_schedule.meetings(section_id,weekday);
CREATE INDEX ON academic_schedule.teaching_assignments(lecturer_external_ref);
CREATE INDEX ON restricted.schedule_enrollments(external_student_ref,enrollment_status);
REVOKE ALL ON SCHEMA academic_schedule FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA academic_schedule FROM PUBLIC;
REVOKE ALL ON restricted.schedule_enrollments FROM PUBLIC;
-- Do not auto grant access. DB steward must create audited, purpose-scoped views and SELECT-only roles.
