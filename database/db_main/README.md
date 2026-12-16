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

### Registrar export with a confirmed academic period

Use the public catalog import when the registrar has confirmed the term and
source of the export. Package exactly `subjects.xlsx`, `sections.xlsx` and
`schedules.xlsx` at the root of the ZIP. Check the row counts and checksum
without a database connection.

```sh
python database/db_main/scripts/import_xlsx.py --source public-catalog.zip --catalog-only --validate-only
```

Import into a staging database with the term and source supplied by the
registrar. The example values below illustrate the argument format.

```sh
python database/db_main/scripts/import_xlsx.py --source public-catalog.zip --catalog-only \
  --academic-term 2569/2 --source-url https://my.ku.th/
```

The public import rejects archives containing an enrollment workbook. It stores
the source URL and academic period with the ZIP checksum. A database reader
with access to those two metadata columns will expose both via `/api/metadata`.
Older read-only roles can continue to serve courses without those fields. For
a new staging reader, use [the reader grants](ops/grant_catalog_reader.sql).

Verify sample course codes, sections and meeting times against the registrar's
export before promotion. Build the matching SBERT index on staging, point it
at the new checksum and verify the catalog and search together. A supplied
academic period identifies the snapshot. Availability can still change after
the source export. [Registrar class schedules](https://registrar.ku.ac.th/class)

The KU Drive `schedules.xlsx` workbook was rechecked on 2 December 2026.
Its SHA-256 matches the deployed snapshot's schedule workbook. It contains one
schedule sheet with section IDs, times and weekday flags. No academic period
appears in its columns or custom properties.
[KU Drive share](https://kudrive.ku.ac.th/index.php/s/s8ccWBcJLGAGDaT)

### Catalog transfer and recovery

When no imported Bangkhen batch exists, the reader checks the live singleton in
`catalog.kupas_snapshot` inside the read-only transaction. PostgreSQL returns metadata,
GE data and master names. It also compares the SHA-256 of the UTF-8 JSONB text of
the course array against the local bootstrap array. An exact match lets the client
reuse those bytes (`catalog_read=postgres-verified-cache`). A different hash or a
missing local cache fetches the complete array (`postgres-full`). Imported batches
continue to take priority. No permissions, database writes or extensions are required.

During an operational failure the public demo may temporarily return
`catalog_fallback=true`. Check `/api/health` for the sanitized
`catalog_error_category` and the database provider for the specific limit. After the
provider restores service, request `/api/metadata` to trigger a retry (15-second
per-instance cooldown). Check `catalog_backend=db_main` and confirm
`catalog_fallback=false` on `/api/health`. Reload old browser tabs after the
dataset changes. The bootstrap dataset is a workbook snapshot, so a healthy
connection alone does not establish current-term enrollment or seat availability.
