# KU Registration PostgreSQL
PostgreSQL primary database + XLSX importer; source contains potentially personal enrollment records.
- cp .env.example .env and set a strong password
- Place uploaded source ZIP with four XLSX files at data/source.zip; this path is ignored by git
- docker compose up -d postgres
- docker compose --profile import run --rm importer
- Verify with queries in docs/VALIDATION.md
- Local-only bound port 5433; no public exposure.
- Row-level source fidelity via sha256 + source_row; ZIP SHA256-idempotent, all 4 imports in one transaction.
- Source schedules store time_from/time_to in minutes since midnight.
- No academic semester is supplied. Do not infer one.
- Provision dedicated read-only application login and apply least privilege. Never use admin credentials in AI runtime.
- No production/UAT signoff or server execution is implied by this repository change.

### Connect the KU-PAS backend

The backend reads the Bangkhen catalog and section times from the latest imported batch with Bangkhen subjects. Set `KU_DB_MAIN_BATCH_SHA256` to select a particular batch. GE names and competencies come from `gened.approved_course_master`. A batch of catalog workbooks has to be imported before switching the backend to this source, and GE records become visible after approval.

Create a dedicated PostgreSQL login without elevated privileges. As the database owner, run `psql -v reader=ku_pas_catalog_reader -f ops/grant_catalog_reader.sql` with the chosen login name. Configure `KU_DB_MAIN_DSN` as a server-side environment variable on the deployment, using that login and a PostgreSQL host reachable from the deployed backend. Redeploy after setting the connection string. Check `/api/metadata` for `catalog_backend: db_main`. The app reads the database at process startup. Restart or redeploy after an import when the new batch needs to be served immediately. The catalog export does not identify the current academic term. Enrollment data remains in the restricted schema.
