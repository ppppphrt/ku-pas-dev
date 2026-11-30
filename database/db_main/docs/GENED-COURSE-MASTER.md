# General Education Catalogue import — gened.xlsx

Source file: user-provided `gened.xlsx`, inspected 27 Nov 2026. **245 catalogue subjects**, 9 columns. This file has no semester/section/room/enrollment/seat availability fields. A course existing in the master does NOT imply that it is open for registration.

## Run in local db_main
```bash
# set POSTGRES_PASSWORD in .env
docker compose up -d postgres
docker compose exec -T postgres psql -U "${POSTGRES_USER:-ku_admin}" -d "${POSTGRES_DB:-ku_registration}" < sql/003_gened_master.sql
docker compose --profile import run --rm gened_importer
```
The source-derived 245-row CSV must be supplied privately at `data/gened_master_import.csv`, and the import service now reads it directly. Original XLSX SHA-256 is recorded below for provenance; the database import batch hashes the CSV actually imported. The importer retains every source column and original row order. Repeated import is idempotent. The source CSV is excluded from git.

## Quality gate
- 245 records, unique `csubject_id` and `subject_code`
- 219 rows with start_year 2567, 16 with 2568, 10 with 2569
- 172 distinct teacher codes (these are source identifiers, not evidence of live lecturer assignments)
- Course `01177144-67` has competency weights summing to zero and is tagged `review_required`, not corrected automatically.
- All imported batches start `pending_review`. Only the data steward may approve batch publication after verifying origin and the anomalous record. Approved view excludes QA-flagged records. Never assign `term_code` or mark sections open from this XLSX.
- Do not infer `start_year` represents the semester in which the course is currently offered.

## Database placement
`gened.source_batches` — raw provenance/review lifecycle.
`gened.course_versions` — versioned original catalogue fields.
`gened.review_candidates` — restricted auditing.
`gened.approved_course_master` — approved valid rows only.

Course opening requires separate official term-based offering feed, then joins by `subject_code` to `academic_schedule.sections`, after campus/semester normalization and approval. Do not expose unpublished master to AI as current offerings.

## SHA-256 expected for this uploaded workbook
`f09cec6c9aab68fad5062d92e267909ff1716ba61e7f51fad0f889ec03440f65`

## No production claim
The migration and importer are committed. PostgreSQL is not populated until this Docker Compose importer runs in an authorized environment. No change to protected main is authorized by a Draft MR.
