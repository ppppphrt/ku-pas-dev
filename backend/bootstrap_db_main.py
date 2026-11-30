"""Initialize the KU-PAS catalog in its own PostgreSQL deployment."""

import gzip
import hashlib
import json
import os
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

from catalog import Catalog
from chat import GEData, GEExport
from db_main import BANGKHEN
from ge_master import course_names

ROOT = Path(__file__).resolve().parents[1]
READER = "ku_pas_catalog_reader"


def bootstrap(dsn, reader_password):
    with gzip.open(ROOT / "backend/data/catalog.json.gz", "rt", encoding="utf-8") as source:
        payload = json.load(source)
    original_version = payload["metadata"]["dataset_version"]
    ge = GEExport.model_validate_json((ROOT / "backend/data/gened.json").read_text())
    if ge.dataset_version != original_version:
        raise ValueError("The GE export version does not match the bundled catalog")

    courses = [course for course in payload["courses"] if course["campus"] == BANGKHEN]
    for course in courses:
        course["sections"] = [
            section for section in course["sections"] if section["campus"] == BANGKHEN
        ]
    if not courses:
        raise ValueError("The bundled catalog has no Bangkhen courses")
    digest = hashlib.sha256(json.dumps(courses, ensure_ascii=False).encode()).hexdigest()
    version = f"db-main-seed-v1:{digest}"
    payload["courses"] = courses
    payload["metadata"] = {
        **payload["metadata"],
        "dataset_version": version,
        "catalog_backend": "db_main",
        "data_source": "PostgreSQL db_main · KU Drive workbook snapshot",
        "counts": {
            "subject_rows": len(courses),
            "joinable_sections": sum(len(course["sections"]) for course in courses),
            "schedulable_sections": sum(
                section["schedule_complete"] for course in courses for section in course["sections"]
            ),
        },
    }
    catalog = Catalog.from_payload(payload)
    ge = GEExport.model_validate({
        **ge.model_dump(exclude={"courses", "offerings"}),
        "dataset_version": version,
        "courses": [
            course for course in ge.courses
            if course.status == "verified" and course.subject_code in catalog.by_code
        ],
    })
    names = {
        row.subject_code: (
            catalog.by_code[row.subject_code]["subject_name_th"],
            catalog.by_code[row.subject_code]["subject_name_en"],
        )
        for row in ge.courses
    }
    names.update(course_names())
    GEData.from_export(catalog, ge, names)

    with psycopg.connect(dsn, connect_timeout=5) as connection:
        connection.execute("SELECT pg_advisory_xact_lock(94017712)")
        connection.execute((ROOT / "database/db_main/sql/004_kupas_snapshot.sql").read_text())
        role = sql.Identifier(READER)
        exists = connection.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (READER,)).fetchone()
        operation = sql.SQL("ALTER ROLE") if exists else sql.SQL("CREATE ROLE")
        connection.execute(
            sql.SQL("{} {} LOGIN PASSWORD {}").format(operation, role, sql.Literal(reader_password))
        )
        grants = (ROOT / "database/db_main/ops/grant_catalog_reader.sql").read_text()
        # The psql wrapper owns transaction statements. Bootstrap already has a transaction.
        connection.execute(
            grants.replace("BEGIN;", "").replace("COMMIT;", "").replace(':"reader"', role.as_string())
        )
        connection.execute(sql.SQL("GRANT SELECT ON catalog.kupas_snapshot TO {}").format(role))
        connection.execute(
            """
            INSERT INTO catalog.kupas_snapshot (catalog, ge, master_names)
            VALUES (%s, %s, %s)
            ON CONFLICT (singleton) DO UPDATE SET
                catalog = EXCLUDED.catalog, ge = EXCLUDED.ge, master_names = EXCLUDED.master_names
            WHERE (catalog.kupas_snapshot.catalog, catalog.kupas_snapshot.ge,
                   catalog.kupas_snapshot.master_names)
                  IS DISTINCT FROM (EXCLUDED.catalog, EXCLUDED.ge, EXCLUDED.master_names)
            """,
            (Jsonb(payload), Jsonb(ge.model_dump(mode="json")), Jsonb(names)),
        )
    print(f"db_main has {len(courses)} Bangkhen courses and {len(names)} GE identities.")


if __name__ == "__main__":
    bootstrap(os.environ["KU_DB_BOOTSTRAP_DSN"], os.environ["KU_DB_READER_PASSWORD"])
