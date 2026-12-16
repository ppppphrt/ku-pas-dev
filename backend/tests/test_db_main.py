"""Exercise the production catalog loader with a disposable PostgreSQL database."""

import os

import psycopg
import pytest
from fastapi.testclient import TestClient

import db_main
from bootstrap_db_main import READER, bootstrap
from main import create_app

ADMIN_DSN = os.getenv("TEST_DB_MAIN_DSN")


@pytest.mark.skipif(not ADMIN_DSN, reason="Requires disposable db_main PostgreSQL")
def test_db_main_serves_bangkhen_catalog_and_approved_ge(monkeypatch):
    bootstrap(ADMIN_DSN, "test_reader")
    dsn = psycopg.conninfo.make_conninfo(ADMIN_DSN, user=READER, password="test_reader")
    monkeypatch.setenv("KU_DB_MAIN_DSN", dsn)
    monkeypatch.setattr(
        db_main, "course_names",
        lambda: {"00000005-67": ("พื้นฐานพฤกษศาสตร์", "Botany fundamentals")},
    )
    with TestClient(create_app(semantic=False, demo=True)) as client:
        metadata = client.get("/metadata").json()
        assert metadata["catalog_backend"] == "db_main"
        assert metadata["catalog_read"] == "postgres-verified-cache"
        assert metadata["dataset_version"].startswith("db-main-seed-v1:")
        assert metadata["counts"]["subject_rows"] > 0
        response = client.post("/chat?quick=true", json={
            "message": "01001317-67",
            "dataset_version": metadata["dataset_version"],
        })
        response.raise_for_status()
        row, = response.json()["results"]
        assert row["classification"]["status"] == "verified"
        assert row["course"]["campus"] == "บางเขน"
        lookup = client.post("/chat?quick=true", json={
            "message": "พื้นฐานพฤกษศาสตร์",
            "dataset_version": metadata["dataset_version"],
        })
        lookup.raise_for_status()
        assert "พื้นฐานพฤกษศาสตร์ (00000005-67)" in lookup.json()["message"]

    # Change a course without updating the version. A version-only cache would serve stale data.
    with psycopg.connect(ADMIN_DSN) as connection:
        connection.execute("""
            UPDATE catalog.kupas_snapshot SET catalog =
                jsonb_set(catalog, '{courses,0,subject_name_th}', to_jsonb('ฐานข้อมูลทดสอบ'::text))
        """)
    live, _ = db_main.load_db_main(dsn)
    assert live.metadata["catalog_read"] == "postgres-full"
    assert live.courses[0]["subject_name_th"] == "ฐานข้อมูลทดสอบ"
    with monkeypatch.context() as patch:
        patch.setattr(db_main, "_seed_cache", lambda: (None, None))
        uncached, _ = db_main.load_db_main(dsn)
        assert uncached.courses[0]["subject_name_th"] == "ฐานข้อมูลทดสอบ"

    with psycopg.connect(ADMIN_DSN) as connection:
        connection.execute("""
            INSERT INTO ingestion.batches (sha256, source_name, academic_term)
            VALUES ('test-batch', 'https://my.ku.th/', '2569/2');
            INSERT INTO catalog.subjects_raw (
                sha256, source_row, subject_code, subject_name_th, subject_name_en, campus_name_th, credit
            ) VALUES
                ('test-batch', 2, '00000001-67', 'แปลงเกษตร', 'Test garden', 'บางเขน', '3'),
                ('test-batch', 3, '00000002-67', 'อีกวิทยาเขต', 'Other campus', 'ศรีราชา', '3');
            INSERT INTO catalog.sections_raw (
                sha256, source_row, section_id, subject_code, section_code, campus_name_th
            ) VALUES
                ('test-batch', 2, '1', '00000001-67', '101', 'บางเขน'),
                ('test-batch', 3, '2', '00000001-67', '102', 'ศรีราชา'),
                ('test-batch', 4, '3', '00000001-67', '103', 'บางเขน');
            INSERT INTO catalog.schedules_raw (sha256, source_row, section_id, time_from, time_to, mon)
            VALUES ('test-batch', 2, '1', '540', '600', '1'),
                   ('test-batch', 3, '3', '', '600', '1');
            INSERT INTO gened.source_batches (sha256, filename, total_rows, review_status, reviewed_at)
            VALUES ('approved', 'GE.xlsx', 2, 'approved', now()),
                   ('pending', 'draft.xlsx', 1, 'pending_review', NULL);
            INSERT INTO gened.course_versions (
                source_sha, source_row, csubject_id, subject_code, subject_name_th,
                subject_name_en, start_year, teacher_code, competency_ids, comp_weights, gelo_ids, qa_status
            ) VALUES
                ('approved', 2, 1, '00000001-67', 'แปลงเกษตร', 'Test garden', 2567, 'private', '1,2', '80,20', '1', 'valid'),
                ('approved', 3, 2, '00000003-67', 'ฝึกปลูกต้นไม้', 'Test trees', 2567, 'private', '2', '100', '1', 'valid'),
                ('pending', 2, 3, '00000004-67', 'ข้อมูลรอตรวจ', 'Pending', 2567, 'private', '1', '100', '1', 'valid');
        """)
    with psycopg.connect(dsn, autocommit=True) as connection:
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            connection.execute("SELECT * FROM restricted.enrollments_raw")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            connection.execute("SELECT teacher_code FROM gened.approved_course_master")

    with TestClient(create_app(semantic=False, demo=True)) as client:
        metadata = client.get("/metadata").json()
        assert metadata["catalog_backend"] == "db_main"
        assert metadata["academic_year"] == 2569
        assert metadata["semester"] == 2
        assert metadata["source_url"] == "https://my.ku.th/"
        v = metadata["dataset_version"]
        assert client.get("/health").json()["courses_loaded"] == 1

        def ask(message):
            response = client.post("/chat?quick=true", json={"message": message, "dataset_version": v})
            response.raise_for_status()
            return response.json()

        row, = ask("00000001-67")["results"]
        assert row["classification"]["competency_weights"] == {"1": 80, "2": 20}
        sections = {r["section"]["section_id"]: r for r in row["sections"]}
        assert sections.keys() == {"1", "3"}
        assert sections["1"]["section"]["time_slots"][0]["start"] == "09:00"
        assert sections["1"]["snapshot_remaining"] is None
        assert not sections["3"]["can_plan"]
        assert "ฝึกปลูกต้นไม้ (00000003-67)" in ask("ฝึกปลูกต้นไม้")["message"]
        assert "พื้นฐานพฤกษศาสตร์ (00000005-67)" in ask("พื้นฐานพฤกษศาสตร์")["message"]
        assert "ไม่พบรหัสนี้" in ask("00000004-67")["message"]

    with psycopg.connect(ADMIN_DSN) as connection:
        connection.execute("REVOKE SELECT (source_name, academic_term) ON ingestion.batches FROM ku_pas_catalog_reader")
    with TestClient(create_app(semantic=False, demo=True)) as client:
        metadata = client.get("/metadata").json()
        assert metadata["academic_year"] is None and metadata["semester"] is None
        assert metadata["source_url"] == ""

    monkeypatch.setenv("KU_DB_MAIN_BATCH_SHA256", "unavailable-batch")
    with TestClient(create_app(semantic=False, demo=True)) as client:
        assert client.get("/health").json()["status"] == "degraded"
        assert client.get("/metadata").status_code == 503


def test_catalog_recovers_after_transient_startup_failure(monkeypatch):
    from types import SimpleNamespace

    import main

    clock = [0]
    calls = []
    ge = object()

    def load(*args):
        calls.append(args)
        if len(calls) == 1:
            raise psycopg.OperationalError("unavailable")
        return SimpleNamespace(metadata={}, courses=[], semantic_ready=False, semantic_error=None), ge

    monkeypatch.setenv("KU_DB_MAIN_DSN", "test-only")
    monkeypatch.delenv("KU_SEMANTIC_INDEX_DSN", raising=False)
    monkeypatch.setenv("KU_SEMANTIC_ENABLED", "false")
    monkeypatch.setattr(main, "load_db_main", load)
    monkeypatch.setattr(main, "monotonic", lambda: clock[0])
    with TestClient(create_app(semantic=False, demo=True)) as client:
        assert client.get("/metadata").status_code == 503
        assert len(calls) == 1
        clock[0] = 16
        assert client.get("/metadata").status_code == 200
        assert client.app.state.ge is ge
        assert client.get("/health").json()["status"] == "ok"
        assert len(calls) == 2


@pytest.mark.parametrize("reason, category", [("connection refused", "refused"), ("quota exceeded", "quota")])
def test_public_demo_serves_backup_then_recovers(monkeypatch, reason, category):
    from types import SimpleNamespace

    import main

    clock = [0]
    calls = []

    def load(*args):
        calls.append(args)
        if len(calls) == 1:
            raise psycopg.OperationalError(reason)
        return SimpleNamespace(metadata={"dataset_version": "live"}, courses=[],
                               semantic_ready=False, semantic_error=None), object()

    monkeypatch.setenv("KU_DB_MAIN_DSN", "test-only")
    monkeypatch.delenv("KU_DB_MAIN_BATCH_SHA256", raising=False)
    monkeypatch.delenv("KU_SEMANTIC_INDEX_DSN", raising=False)
    monkeypatch.setenv("KU_SEMANTIC_ENABLED", "false")
    monkeypatch.setattr(main, "load_db_main", load)
    monkeypatch.setattr(main, "monotonic", lambda: clock[0])
    with TestClient(create_app(semantic=False, demo=True, allow_catalog_fallback=True)) as client:
        meta = client.get("/metadata").json()
        assert meta["catalog_fallback"]
        assert client.get("/health").json()["catalog_error_category"] == category
        assert client.get("/health").json()["status"] == "degraded"
        request = {"message": "01001317-67", "dataset_version": meta["dataset_version"]}
        assert client.post("/chat", json=request).json()["results"]
        assert len(calls) == 1
        clock[0] = 16
        assert client.get("/metadata").json()["dataset_version"] == "live"
        assert client.get("/health").json()["status"] == "ok"
        assert client.get("/health").json()["catalog_error_category"] is None
        assert client.post("/chat", json=request).status_code == 409
