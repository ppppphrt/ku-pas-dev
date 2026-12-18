"""Exercise the actual deployment entrypoint with the bundled course snapshot."""

import importlib
from pathlib import Path

from fastapi.testclient import TestClient


def test_public_demo_api_and_spa(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    deployment = importlib.import_module("app")
    with TestClient(deployment.app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"
        assert health.json()["courses_loaded"] > 0
        metadata = client.get("/api/metadata").json()
        assert metadata["demo_mode"] is True
        assert metadata["semantic_ready"] is False
        assert deployment.api.state.accounts is None
        result = client.get("/api/keyword-search", params={"q": "01001241"})
        assert result.status_code == 200
        assert result.json()["total_results"] > 0
        validation = client.post(
            "/api/timetable/validate",
            json={"dataset_version": metadata["dataset_version"], "items": []},
        )
        assert validation.status_code == 200
        chat = client.post(
            "/api/chat",
            json={
                "message": "สนใจภาษา",
                "dataset_version": metadata["dataset_version"],
                "items": [],
            },
        )
        assert chat.status_code == 200
        for path in ("/api/auth/me", "/api/timetable"):
            assert client.get(path).status_code == 403
        assert (
            client.post(
                "/api/auth/login", json={"username": "demo", "password": "test-password"}
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/api/auth/register",
                json={"username": "demo", "email": "demo@example.com", "password": "test-password"},
            ).status_code
            == 403
        )
        # API misses must never be swallowed by the SPA HTML fallback.
        assert client.get("/api/not-a-route").status_code == 404
        for path in ("/", "/timetable", "/chat", "/courses/01001241-64"):
            page = client.get(path, headers={"Accept": "text/html"})
            assert page.status_code == 200
            assert '<div id="root">' in page.text


def test_course_detail_separates_category_evidence_from_prerequisites(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    deployment = importlib.import_module("app")
    with TestClient(deployment.app) as client:
        ge = client.get("/api/courses/01005101-67").json()
        assert ge["verified_ge"] is True
        assert ge["program_classification"] is None
        assert ge["prerequisites"] is None

        program = client.get("/api/courses/01219222-65").json()
        assert program["verified_ge"] is False
        assert program["program_classification"]["program"] == "SKE"
        assert program["program_classification"]["academic_year"] == 2565
        assert program["program_classification"]["category"] == "required"

        unknown = client.get("/api/courses/01001241-64").json()
        assert unknown["verified_ge"] is False
        assert unknown["program_classification"] is None


def test_chat_answers_specific_course_questions_and_preserves_filters(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    deployment = importlib.import_module("app")
    with TestClient(deployment.app) as client:
        version = client.get("/api/metadata").json()["dataset_version"]

        def ask(message, **fields):
            response = client.post(
                "/api/chat?quick=true",
                json={"message": message, "dataset_version": version, **fields},
            )
            response.raise_for_status()
            return response.json()

        answer = ask("01005101-67 กับ 01219222-65 อันไหนเป็น GE อันไหนวิชาภาค")
        assert answer["retrieval"] == "course-facts"
        assert answer["answer_sources"] == ["01005101-67", "01219222-65"]
        assert "วิชาศึกษาทั่วไป" in answer["message"] and "SKE 2565" in answer["message"]

        answer = ask("01005101-67 เรียนวันไหน", state={"days": ["Fri"]})
        assert "พฤหัสบดี 08:00–11:00" in answer["message"]
        assert "ยังไม่ระบุเทอม" in answer["message"]
        assert answer["state"]["days"] == ["Fri"]
        assert answer["state"]["interest"] == "01005101-67"

        followup = ask("เหลือกี่ที่นั่ง", state=answer["state"])
        assert followup["answer_sources"] == ["01005101-67"]
        assert "MyKU" in followup["message"]
        assert "300" not in followup["message"]

        unknown = ask("วิชา 01219999-99 เรียนวันไหน")
        assert unknown["results"] == [] and "ไม่พบรหัส 01219999-99" in unknown["message"]
        ambiguous = ask("เทคโนโลยีเกษตรสมัยใหม่ เรียนวันไหน")
        assert ambiguous["needs_clarification"] and "01005101-67" in ambiguous["message"]
        prerequisite = ask("01005101-67 ต้องผ่านวิชาอะไรก่อน")
        assert "ยังไม่ระบุว่าต้องเรียนวิชาใดมาก่อน" in prerequisite["message"]

        filtered = ask("อยากได้ GE ไม่เอาภาษา พุธหรือศุกร์ 09:00-12:00 ไม่เกิน 3 หน่วยกิต")
        assert filtered["results"]
        assert filtered["state"]["min_credits"] is None and filtered["state"]["max_credits"] == 3
        assert filtered["state"]["days"] == ["Wed", "Fri"]
        assert all(row["classification"]["status"] == "verified" for row in filtered["results"])


def test_exact_course_codes_are_visible_even_without_ge_or_schedule(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    deployment = importlib.import_module("app")
    codes = ["01219346-65", "01219325-65", "01219222-65", "01219497-65", "01219499-65"]
    missing = "01219346-99"
    with TestClient(deployment.app) as client:
        metadata = client.get("/api/metadata").json()
        response = client.post(
            "/api/chat?quick=true&ge_mode=fit",
            json={
                "message": "ค้นหารหัสวิชา " + "\n".join([*codes, missing]),
                "dataset_version": metadata["dataset_version"],
                "state": {"verified_ge_only": True, "days": ["Sat"], "offered_only": True},
            },
        )
        assert response.status_code == 200
        data = response.json()
        assert data["engine"] == "local-rules-fast"
        assert not data.get("answer_pending")
        assert data["search_context"]["scope"] == "catalog"
        assert data["state"]["verified_ge_only"]
        assert data["state"]["days"] == ["Sat"]
        assert [row["course"]["subject_code"] for row in data["results"]] == codes
        assert all(any(s["can_plan"] for s in row["sections"]) for row in data["results"][:2])
        assert all(not row["sections"] for row in data["results"][2:])
        assert "พบ 5 จาก 6 รหัส" in data["message"]
        assert ", ".join(codes[2:]) in data["message"]
        assert missing in data["message"]


def test_bangkhen_competencies_use_workbook_weights(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    deployment = importlib.import_module("app")
    monkeypatch.delenv("CHAT_OLLAMA_MODEL", raising=False)
    with TestClient(deployment.app) as client:
        metadata = client.get("/api/metadata").json()
        ge = deployment.api.state.ge
        verified = [c for c in ge.courses.values() if c["status"] == "verified"]
        assert len(verified) == 193
        agriculture = ge.courses["01001317-67"]
        assert agriculture["competency_weights"][2] == 40
        assert 3 not in agriculture["competencies"]
        assert len(ge.courses) == len(verified)
        assert all(s["status"] == "verified" for s in ge.offerings.values())

        response = client.post(
            "/api/chat?quick=true&ge_mode=browse",
            json={
                "message": "สมรรถนะ 67 ด้าน 4",
                "dataset_version": metadata["dataset_version"],
                "state": {"interest": "unrelated previous search"},
            },
        )
        assert response.status_code == 200
        data = response.json()
        assert data["state"]["competency"] == 4
        assert data["state"]["interest"] == ""
        assert data["sources"]["ge"]["source_name"] == "gened.xlsx"
        assert data["total_results"] > 8
        weights = []
        for row in data["results"]:
            assert row["course"]["campus"] == "บางเขน"
            assert row["classification"]["status"] == "verified"
            weights.append(row["classification"]["competency_weights"]["4"])
        assert min(weights) > 0
        assert weights == sorted(weights, reverse=True)


def test_ge_request_excluding_languages_with_flexible_availability(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    deployment = importlib.import_module("app")
    with TestClient(deployment.app) as client:
        response = client.post("/api/chat?quick=true", json={
            "message": "อยากได้วิชา ge ที่ไม่เกี่ยวกับภาษา วันไหนเวลาไหนก็ได้",
            "dataset_version": client.get("/api/metadata").json()["dataset_version"],
            "state": {"interest": "ภาษา", "days": ["Tue"], "start_time": "09:00"},
        })
        response.raise_for_status()
        data = response.json()
        assert data["engine"] == "local-rules-fast"
        assert data["state"]["exclude_languages"] and data["state"]["verified_ge_only"]
        assert not data["state"]["interest"] and not data["state"]["days"]
        assert data["state"]["start_time"] is data["state"]["end_time"] is None
        assert 0 < data["total_results"] < len(deployment.api.state.ge.courses)
        assert all(row["classification"]["status"] == "verified" for row in data["results"])
        assert all("ภาษา" not in row["course"]["subject_name_th"] for row in data["results"])


def test_software_to_game_advice_with_and_without_provider(monkeypatch):
    import json

    import chat_llm

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    deployment = importlib.import_module("app")
    with TestClient(deployment.app) as client:
        version = client.get("/api/metadata").json()["dataset_version"]

        def ask(message, state=None, quick=False):
            return client.post(
                "/api/chat", params={"quick": quick},
                json={"dataset_version": version, "message": message, "state": state or {}},
            ).json()

        first = ask("มีวิชาอะไรน่าเรียนบ้าง ถ้าอยากทำงานสายซอฟแวร์")
        assert first["state"]["interest"] == "พัฒนาซอฟต์แวร์"
        assert "การสร้างซอฟต์แวร์" in first["message"]
        assert "เว็บ แอป หรือเกม" in first["message"]
        second = ask("อยากเรียนเกี่ยวกับการทำเกม", first["state"])
        assert "การโปรแกรมเกม" in second["message"]
        assert "การผลิตเกมดิจิทัล" in second["message"]
        assert "MyKU" in second["message"]
        assert all("เกม" in r["course"]["subject_name_th"] for r in second["results"])
        for reply in (first, second):
            assert all(t not in reply["message"] for t in ("snapshot", "เริ่มใหม่", "ใช่ไหม"))
        friday = ask("วันศุกร์มีไหม", second["state"])
        assert friday["state"]["days"] == ["Fri"]
        assert not friday["results"]

        monkeypatch.setenv("LLM_API_KEY", "test-only")
        monkeypatch.setenv("LLM_MODEL", "test")

        def complete(messages, *, brief):
            assert brief
            context = json.loads(messages[-1]["content"])
            assert context["previous_topic"] == first["state"]["interest"]
            assert "ฟิสิกส์" in context["courses"][0]["description"]
            return "ลองดูการโปรแกรมเกมครับ มีเรื่องการจำลองฟิสิกส์ด้วย"

        monkeypatch.setattr(chat_llm, "complete", complete)
        assert ask("เกม", first["state"], quick=True)["answer_pending"]
        generated = ask("เกม", first["state"])
        assert generated["answer_engine"] == "llm-api"
        assert "การจำลองฟิสิกส์ด้วย" in generated["message"]

        def timeout(*args, **kwargs):
            raise TimeoutError()

        monkeypatch.setattr(chat_llm, "complete", timeout)
        fallback = ask("อยากทำเกม", first["state"])
        assert fallback["answer_engine"] == "local-template"
        assert fallback["llm_answer_attempted"]
        assert fallback["message"] == second["message"]


def test_game_class_times_do_not_ask_for_a_preferred_day(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    deployment = importlib.import_module("app")
    with TestClient(deployment.app) as client:
        version = client.get("/api/metadata").json()["dataset_version"]
        result = client.post("/api/chat?stream=true", json={
            "dataset_version": version, "message": "อยากเรียนเขียนเกม มีวันไหนบ้าง",
        }).json()
        assert result["show_course_times"] and result["results"]
        assert all("เกม" in r["course"]["subject_name_th"] for r in result["results"])
        assert "MyKU" in result["message"] and "วันไหน" not in result["message"]
        assert "ยังไม่มีหมู่" in result["message"]
