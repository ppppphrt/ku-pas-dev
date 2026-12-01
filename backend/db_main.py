"""Build the catalog and GE index from a consistent, read-only db_main snapshot."""

import psycopg
from psycopg.rows import dict_row

from catalog import Catalog
from chat import GEData, GEExport
from ge_master import course_names
from import_ku_data import normalize_catalog

BANGKHEN = "บางเขน"


def load_db_main(dsn, batch_sha=None):
    with psycopg.connect(dsn, connect_timeout=5, row_factory=dict_row) as connection:
        connection.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        connection.execute("SET LOCAL statement_timeout = '10s'")
        batch = connection.execute(
            """
            SELECT b.sha256, b.completed_at
            FROM ingestion.batches AS b
            WHERE (%(sha)s::text IS NULL OR b.sha256 = %(sha)s)
              AND EXISTS (
                SELECT 1 FROM catalog.subjects AS c
                WHERE c.sha256 = b.sha256 AND btrim(c.campus_name_th) = %(campus)s
              )
            ORDER BY b.completed_at DESC, b.sha256 DESC
            LIMIT 1
            """,
            {"sha": batch_sha, "campus": BANGKHEN},
        ).fetchone()
        if batch is None:
            if batch_sha is None:
                seed = connection.execute(
                    "SELECT catalog, ge, master_names FROM catalog.kupas_snapshot WHERE singleton"
                ).fetchone()
                if seed:
                    catalog = Catalog.from_payload(seed["catalog"])
                    ge = GEExport.model_validate(seed["ge"])
                    names = course_names() | seed["master_names"]
                    return catalog, GEData.from_export(catalog, ge, names)
            raise ValueError("No matching Bangkhen catalog batch in db_main")

        params = {"sha": batch["sha256"], "campus": BANGKHEN}
        subjects = connection.execute(
            """
            SELECT subject_code, subject_name_th, subject_name_en, subject_desc_th,
                   subject_desc_en, credit, faculty_name_th, campus_name_th
            FROM catalog.subjects
            WHERE sha256 = %(sha)s AND btrim(campus_name_th) = %(campus)s
            ORDER BY source_row
            """,
            params,
        ).fetchall()
        sections = connection.execute(
            """
            SELECT section_id, subject_code, section_code, faculty_name_th, campus_name_th,
                   total_seat, total_registered
            FROM catalog.sections
            WHERE sha256 = %(sha)s AND btrim(campus_name_th) = %(campus)s
            ORDER BY source_row
            """,
            params,
        ).fetchall()
        schedules = connection.execute(
            """
            SELECT t.section_id, t.time_from, t.time_to,
                   t.mon, t.tue, t.wed, t.thu, t.fri, t.sat, t.sun
            FROM catalog.schedules AS t
            WHERE t.sha256 = %(sha)s AND EXISTS (
                SELECT 1 FROM catalog.sections AS s
                WHERE s.sha256 = t.sha256 AND s.section_id = t.section_id
                  AND btrim(s.campus_name_th) = %(campus)s
            )
            ORDER BY t.source_row
            """,
            params,
        ).fetchall()
        ge_rows = connection.execute(
            """
            SELECT subject_code, subject_name_th, subject_name_en, competency_ids, comp_weights,
                   reviewed_at
            FROM gened.approved_course_master
            ORDER BY subject_code
            """
        ).fetchall()

    courses, counts, *_ = normalize_catalog(subjects, sections, schedules)
    version = f"db-main-v1:{batch['sha256']}"
    catalog = Catalog.from_payload({
        "metadata": {
            "dataset_version": version,
            "catalog_backend": "db_main",
            "data_source": "PostgreSQL db_main",
            "source_url": "",
            "updated_at": batch["completed_at"].isoformat(),
            "academic_year": None,
            "semester": None,
            "counts": dict(counts),
        },
        "courses": courses,
    })
    names, classifications = {}, []
    for row in ge_rows:
        code = row["subject_code"]
        if code in names:
            raise ValueError("Duplicate approved GE course in db_main")
        names[code] = row["subject_name_th"], row["subject_name_en"]
        if code in catalog.by_code:
            ids = map(int, row["competency_ids"].split(","))
            scores = map(float, row["comp_weights"].split(","))
            pairs = dict(zip(ids, scores, strict=True))
            classifications.append({
                "subject_code": code,
                "status": "verified",
                "competencies": sorted(key for key, weight in pairs.items() if key <= 8 and weight > 0),
                "competency_weights": {key: weight for key, weight in pairs.items() if weight},
            })
    reviewed_at = max((row["reviewed_at"] for row in ge_rows if row["reviewed_at"]), default=None)
    ge = GEExport(
        dataset_version=version,
        source_url="",
        source_name="PostgreSQL db_main · approved GE master",
        updated_at=reviewed_at.isoformat() if reviewed_at else "",
        courses=classifications,
    )
    return catalog, GEData.from_export(catalog, ge, course_names() | names)
