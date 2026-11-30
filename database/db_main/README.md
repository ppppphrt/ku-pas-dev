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
