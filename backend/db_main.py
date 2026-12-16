"""Build the catalog and GE index from a consistent, read-only db_main snapshot."""

import gzip
import hashlib
import json
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit
from zlib import error as ZlibError

import psycopg
from psycopg.rows import dict_row

from catalog import Catalog
from chat import GEData, GEExport
from ge_master import course_names
from import_ku_data import normalize_catalog

BANGKHEN = "บางเขน"


def catalog_provenance(batch):
    source_name = batch.get("source_name") or ""
    try:
        source_url = urlsplit(source_name)
    except ValueError:
        source_url = urlsplit("")
    host = source_url.hostname or ""
    official_url = (
        source_url.scheme == "https" and (host in {"ku.ac.th", "my.ku.th"} or host.endswith(".ku.ac.th"))
        and not (source_url.username or source_url.password or source_url.fragment or source_url.query)
        and not any(char.isspace() or char == "\\" for char in source_name)
    )
    match = re.fullmatch(r"(\d{4})/([123])", batch.get("academic_term") or "")
    period = (int(match[1]), int(match[2])) if match and 2500 <= int(match[1]) <= 2700 else (None, None)
    return {
        "source_url": source_name if official_url else "",
        "academic_year": period[0],
        "semester": period[1],
    }


@lru_cache(maxsize=128)
def _jsonb_order(keys):
    return sorted(keys, key=lambda key: (len(key.encode()), key.encode()))


def _jsonb_object(row):
    # Match PostgreSQL jsonb text ordering. Any serialization difference is a cache miss.
    return {key: row[key] for key in _jsonb_order(tuple(row))}


def _seed_cache():
    """Reconstruct only the immutable course array used by bootstrap_db_main."""
    path = Path(__file__).parent / "data/catalog.json.gz"
    try:
        with gzip.open(path, "rt", encoding="utf-8") as source:
            payload = json.load(source, object_hook=_jsonb_object)
        courses = [c for c in payload["courses"] if c["campus"] == BANGKHEN]
        for course in courses:
            course["sections"] = [s for s in course["sections"] if s["campus"] == BANGKHEN]
        return courses, hashlib.sha256(json.dumps(courses, ensure_ascii=False).encode()).hexdigest()
    except (OSError, EOFError, ZlibError, TypeError, KeyError, ValueError):
        return None, None


def _load_seed(connection):
    # Always read the live row. Only omit the large array when Postgres verifies
    # its exact bytes. No version-only shortcut, writes, extensions or extra grants.
    cached, digest = _seed_cache()
    seed = connection.execute(
        """
        SELECT catalog->'metadata' AS metadata, ge, master_names,
               CASE WHEN %s::text IS NOT NULL AND
                    encode(sha256(convert_to((catalog->'courses')::text, 'UTF8')), 'hex') = %s
                    THEN NULL ELSE catalog->'courses' END AS courses,
               jsonb_typeof(catalog->'courses') AS courses_type
        FROM catalog.kupas_snapshot WHERE singleton
        """, (digest, digest),
    ).fetchone()
    if not seed or seed["courses_type"] != "array" or not isinstance(seed["metadata"], dict):
        raise ValueError("Missing or malformed db_main seed")
    hit = seed["courses"] is None
    catalog = Catalog.from_payload({
        "metadata": seed["metadata"], "courses": cached if hit else seed["courses"],
    })
    catalog.metadata["catalog_read"] = "postgres-verified-cache" if hit else "postgres-full"
    ge = GEExport.model_validate(seed["ge"])
    return catalog, GEData.from_export(catalog, ge, course_names() | seed["master_names"])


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
                return _load_seed(connection)
            raise ValueError("No matching Bangkhen catalog batch in db_main")

        params = {"sha": batch["sha256"], "campus": BANGKHEN}
        # Older read-only roles may only have access to the checksum and timestamp.
        can_read_provenance = connection.execute(
            """
            SELECT has_column_privilege('ingestion.batches', 'source_name', 'SELECT')
               AND has_column_privilege('ingestion.batches', 'academic_term', 'SELECT') AS allowed
            """
        ).fetchone()["allowed"]
        if can_read_provenance:
            batch.update(connection.execute(
                "SELECT source_name, academic_term FROM ingestion.batches WHERE sha256 = %(sha)s",
                {"sha": batch["sha256"]},
            ).fetchone())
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
            "updated_at": batch["completed_at"].isoformat(),
            **catalog_provenance(batch),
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
