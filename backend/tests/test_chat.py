import json
from types import SimpleNamespace

import pytest

from chat import ChatState, GEData, local_parse
from import_ge_data import install


@pytest.fixture
def chat_client(client, tmp_path):
    catalog = client.app.state.catalog
    for course in catalog.courses:
        course["campus"] = "บางเขน"
        for section in course["sections"]:
            section["campus"] = "บางเขน"
    payload = {
        "dataset_version": "test-v1",
        "source_url": "demo://test",
        "updated_at": "2026-10-24",
        "courses": [
            {
                "subject_code": c["subject_code"],
                "groups": ["อยู่ดีมีสุข"],
                "competencies": [4],
                "status": "mock",
            }
            for c in catalog.courses
        ],
        "offerings": [
            {
                "subject_code": "001-61",
                "section_id": "s001-61",
                "offered": True,
                "remaining": 2,
                "programs": ["regular"],
                "status": "mock",
            }
        ],
    }
    path = tmp_path / "ge.json"
    path.write_text(json.dumps(payload))
    client.app.state.ge = GEData(catalog, path)
    return client


def ask(client, message, **kwargs):
    return client.post("/chat", json={"message": message, "dataset_version": "test-v1", **kwargs})


@pytest.mark.parametrize("message", [
    "ตอนนี้เราขาดวิชาอะไรอีกบ้าง ถึงจะยื่นจบได้",
    "ตอนนี้ gened ของเราครบตามหลักสูตรแล้วหรือยัง",
])
def test_progress_questions_never_reuse_course_search(chat_client, monkeypatch, message):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: pytest.fail("Progress requires a plan"))
    state = {"interest": "อังกฤษ", "exclude_english": True, "verified_ge_only": True}
    response = ask(chat_client, message, state=state)
    response.raise_for_status()
    data = response.json()
    assert data["degree_plan_required"]
    assert data["retrieval"] == "not-run"
    assert data["results"] == []
    assert data["state"]["interest"] == "อังกฤษ"


def test_followup_and_reset():
    state = local_parse("สนใจภาษา", ChatState())
    state = local_parse("เฉพาะวันศุกร์ 09:00-16:00", state)
    assert state.interest == "ภาษา"
    assert state.days == ["Fri"]
    assert (state.start_time, state.end_time) == ("09:00", "16:00")
    assert local_parse("เริ่มใหม่", state) == ChatState()


@pytest.mark.parametrize(
    ("message", "low", "high"),
    [
        ("ไม่เกิน 3 หน่วยกิต", None, 3),
        ("อย่างน้อย 2 หน่วยกิต", 2, None),
        ("2–3 หน่วยกิต", 2, 3),
        ("3 หน่วยกิต", 3, 3),
        ("at most 2 credits", None, 2),
    ],
)
def test_explicit_credit_comparisons_replace_previous_bounds(message, low, high):
    previous = ChatState(min_credits=5, max_credits=5, days=["Wed"])
    state = local_parse(message, previous)
    assert (state.min_credits, state.max_credits) == (low, high)
    assert state.days == ["Wed"]


def test_vague_help_and_reversed_credit_range_ask_before_search(chat_client, monkeypatch):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    calls = []

    def clarify(messages, schema):
        calls.append(messages)
        return {"message": "สนใจเรื่องไหนครับ"}

    monkeypatch.setattr(chat.chat_llm, "structured", clarify)
    for question in ("ช่วยหน่อยได้ไหม", "Can you help me?", "หา GE 4–2 หน่วยกิต"):
        data = ask(chat_client, question).json()
        assert data["needs_clarification"]
        assert data["retrieval"] == "not-run"
        assert data["results"] == []
    assert len(calls) == 2


def test_language_search_and_followup_use_one_llm_call_each(chat_client, monkeypatch):
    import chat

    catalog = chat_client.app.state.catalog
    chinese = catalog.by_code["005-61"]
    chinese.update(subject_name_th="ภาษาจีนเบื้องต้น", subject_name_en="Chinese")
    spanish = catalog.by_code["002-61"]
    spanish.update(subject_name_th="ภาษาสเปนเบื้องต้น", subject_name_en="Spanish")
    spanish["sections"][0]["time_slots"][0]["day"] = "Tue"
    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    calls = []

    def reply(messages, schema):
        assert "message" in schema["properties"] and "state" not in schema["properties"]
        calls.append(messages)
        context = json.loads(messages[-1]["content"])["retrieved_context"]
        code = context["courses"][0]["code"]
        return {"message": f"ลองดู {code} ในการ์ดรายวิชาครับ", "course_codes": [code]}

    monkeypatch.setattr(chat.chat_llm, "structured", reply)
    first = ask(chat_client, "อยากเรียนภาษาจีน ว่างเฉพาะวันอังคาร ศุกร์").json()
    assert first["engine"] == "ollama" and first["understanding_engine"] == "local-rules-fast"
    assert first["state"]["interest"] == "จีน"
    assert first["state"]["days"] == ["Tue", "Fri"]
    assert first["answer_sources"] == ["005-61"]
    second = ask(chat_client, "แล้วถ้าเป็นภาษาสเปนละ มีมั้ย", state=first["state"]).json()
    assert second["state"]["interest"] == "สเปน"
    assert second["state"]["days"] == ["Tue", "Fri"]
    assert second["answer_sources"] == ["002-61"]
    assert len(calls) == 2


@pytest.mark.parametrize(
    "message",
    [
        "อังกฤษแต่ไม่เอาวันศุกร์",
        "อังกฤษหลังบ่ายสอง",
        "ภาษาอังกฤษกับภาษาจีน",
        "ภาษาจีนต้องมีพื้นฐานไหม",
        "ภาษาสเปนง่ายกว่าอังกฤษมั้ย",
        "วันศุกร์ยกเว้นช่วงสอบ",
    ],
)
def test_complex_questions_still_use_full_llm_understanding(message):
    from chat import fast_search_plan

    assert fast_search_plan(message, ChatState()) is None


def test_fast_no_matches_does_not_claim_llm_failed(chat_client, monkeypatch):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")

    def no_match(messages, schema):
        context = json.loads(messages[-1]["content"])["retrieved_context"]
        assert not context["courses"] and context["state"]["interest"] == "สเปน"
        return {"message": "ยังไม่เจอวิชาภาษาสเปนครับ"}

    monkeypatch.setattr(chat.chat_llm, "structured", no_match)
    data = ask(chat_client, "อยากเรียนภาษาสเปน").json()
    assert data["engine"] == "ollama" and data["llm_failure"] is None
    assert data["total_results"] == 0 and "สเปน" in data["message"]


def test_quick_search_returns_before_llm_then_generates_grounded_answer(chat_client, monkeypatch):
    import chat

    catalog = chat_client.app.state.catalog
    catalog.by_code["005-61"].update(subject_name_th="ภาษาจีน", subject_name_en="Chinese")
    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    calls = []

    def reply(messages, schema):
        calls.append(messages)
        return {"message": "ดูรายละเอียดวิชา 005-61 ในการ์ดครับ", "course_codes": ["005-61"]}

    monkeypatch.setattr(chat.chat_llm, "structured", reply)
    body = {"message": "อยากเรียนภาษาจีน วันอังคาร ศุกร์", "dataset_version": "test-v1"}
    quick = chat_client.post("/chat?quick=true", json=body).json()
    assert quick["answer_pending"] and quick["total_results"] == 1
    assert quick["feedback_receipt"] is None and quick["engine"] == "local-rules-fast"
    assert quick["answer_engine"] == "pending" and not calls
    final = chat_client.post("/chat", json=body).json()
    assert final["engine"] == "ollama" and not final.get("answer_pending")
    assert final["answer_sources"] == ["005-61"] and len(calls) == 1
    assert final["state"] == quick["state"]


def test_llm_patch_preserves_unchanged_filters_and_can_clear_them(monkeypatch):
    import chat

    monkeypatch.setenv("LLM_API_KEY", "test-key")
    monkeypatch.setenv("LLM_MODEL", "test-model")
    seen = []

    def reply(messages, schema):
        seen.append(json.loads(messages[-1]["content"])["previous_state"])
        return {"state": {"interest": "อังกฤษ", "end_time": None}}

    monkeypatch.setattr(chat.chat_llm, "structured", reply)
    previous = ChatState(interest="ญี่ปุ่น", days=["Fri"], end_time="17:00")
    plan, engine = chat.parse("เปลี่ยนเป็นอังกฤษ ไม่จำกัดเวลาสิ้นสุด", previous)
    assert engine == "llm-api"
    assert plan.state.interest == "อังกฤษ"
    assert plan.state.days == ["Fri"] and plan.state.end_time is None
    assert "faculty" not in seen[0]


@pytest.mark.parametrize("message", ["เปลี่ยนเป็นวันจันทร์แทน", "Monday instead"])
def test_llm_day_followup_cannot_erase_previous_time_window(monkeypatch, message):
    import chat

    monkeypatch.setenv("LLM_API_KEY", "test-key")
    monkeypatch.setenv("LLM_MODEL", "test-model")
    monkeypatch.setattr(
        chat.chat_llm,
        "structured",
        lambda *args: {
            "state": {"days": ["Mon"], "start_time": None, "end_time": None},
        },
    )
    previous = ChatState(interest="อังกฤษ", days=["Fri"], start_time="12:00", end_time="17:00")
    plan, engine = chat.parse(message, previous)
    assert engine == "llm-api"
    assert plan.state.days == ["Mon"] and plan.state.interest == "อังกฤษ"
    assert (plan.state.start_time, plan.state.end_time) == ("12:00", "17:00")


@pytest.mark.parametrize("message", ["ทุกเวลา", "ไม่จำกัดเวลา", "any time"])
def test_llm_can_still_explicitly_clear_time_window(monkeypatch, message):
    import chat

    monkeypatch.setenv("LLM_API_KEY", "test-key")
    monkeypatch.setenv("LLM_MODEL", "test-model")
    monkeypatch.setattr(
        chat.chat_llm,
        "structured",
        lambda *args: {
            "state": {"start_time": None, "end_time": None},
        },
    )
    previous = ChatState(start_time="12:00", end_time="17:00")
    plan, engine = chat.parse(message, previous)
    assert engine == "llm-api"
    assert plan.state.start_time is None and plan.state.end_time is None


def test_curriculum_is_not_course_code_suffix():
    state = local_parse("กลุ่มสาระ 64 อยู่ดีมีสุข", ChatState())
    state = local_parse("สมรรถนะ 67 ด้าน 4", state)
    assert (state.curriculum, state.competency, state.group) == ("67", 4, None)
    assert local_parse("กลุ่มสาระ 64", state).competency is None


def test_category_names_are_not_accidentally_used_as_interest():
    for message in ["อยู่ดีมีสุข", "ด้านภาวะผู้นำ", "ภาษากับการสื่อสาร"]:
        assert local_parse(message, ChatState()).interest == ""
    assert local_parse("ว่างทุกวันยกเว้นวันจันทร์", ChatState()).days == [
        "Tue",
        "Wed",
        "Thu",
        "Fri",
        "Sat",
        "Sun",
    ]


def test_full_section_must_fit_and_context_preserved(chat_client):
    first = ask(chat_client, "ค้นหา Programming").json()
    assert first["total_results"] == 2
    second = ask(chat_client, "ว่างวันจันทร์ 09:00-12:00", state=first["state"]).json()
    assert [r["course"]["subject_code"] for r in second["results"]] == ["002-61"]
    assert second["state"]["interest"] == "programming"


def test_mock_status_eligibility_and_conflict(chat_client):
    result = ask(chat_client, "ค้นหา Programming ภาคปกติ").json()
    section = next(r for r in result["results"] if r["course"]["subject_code"] == "001-61")[
        "sections"
    ][0]
    assert section["offering"]["status"] == "mock"
    assert section["eligibility"] == "program_matches"  # Never 'eligible'.
    special = ask(chat_client, "ภาคพิเศษ", state=result["state"]).json()
    section = next(r for r in special["results"] if r["course"]["subject_code"] == "001-61")[
        "sections"
    ][0]
    assert section["eligibility"] == "program_mismatch"
    assert not section["can_plan"]
    collision = ask(
        chat_client, "ค้นหา Calculus", items=[{"subject_code": "001-61", "section_id": "s001-61"}]
    ).json()
    assert collision["results"][0]["sections"][0]["conflicts"]
    assert not collision["results"][0]["sections"][0]["can_plan"]


def test_capacity_and_offering_status_block_demo_planning(chat_client):
    offering = chat_client.app.state.ge.offerings[("001-61", "s001-61")]
    for changes in [{"remaining": 0}, {"remaining": 1, "offered": False}]:
        offering.update(changes)
        data = ask(chat_client, "ค้นหา Programming").json()
        section = next(r for r in data["results"] if r["course"]["subject_code"] == "001-61")[
            "sections"
        ][0]
        assert not section["can_plan"]


def test_bangkhen_only_and_unknown_is_not_closed(chat_client):
    catalog = chat_client.app.state.catalog
    catalog.by_code["001-61"]["campus"] = "กำแพงแสน"
    result = ask(chat_client, "ค้นหา Programming").json()
    assert result["total_results"] == 1
    section = result["results"][0]["sections"][0]
    assert section["offering"] is None
    assert section["eligibility"] == "unknown"


@pytest.mark.parametrize("message", [" "])
def test_invalid_input_does_not_change_timetable(chat_client, message):
    assert ask(chat_client, message).status_code == 422


def test_version_and_invalid_refs(chat_client):
    assert (
        chat_client.post("/chat", json={"message": "hello", "dataset_version": "old"}).status_code
        == 409
    )
    assert (
        ask(
            chat_client, "hello", items=[{"subject_code": "FAKE", "section_id": "oops"}]
        ).status_code
        == 422
    )


def test_local_model_failure_falls_back(chat_client, monkeypatch):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")

    def offline(*args, **kwargs):
        raise OSError("offline")

    monkeypatch.setattr(chat.chat_llm, "urlopen", offline)
    data = ask(chat_client, "ช่วยแนะนำวิชาเกี่ยวกับ Programming").json()
    assert data["engine"] == "local-rules-fallback"
    assert data["llm_failure"] == {"stage": "understanding", "reason": "connection_error"}


def test_understanding_timeout_is_identifiable_without_leaking_input(chat_client, monkeypatch):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")

    def timeout(*args, **kwargs):
        raise TimeoutError("private provider detail")

    monkeypatch.setattr(chat.chat_llm, "structured", timeout)
    data = ask(chat_client, "ช่วยแนะนำวิชาเกี่ยวกับ Programming").json()
    assert data["llm_failure"] == {"stage": "understanding", "reason": "timeout"}
    assert data["total_results"] == 2
    assert "private provider detail" not in json.dumps(data)


def test_local_model_validated(chat_client, monkeypatch):
    import io

    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    replies = iter(
        [
            {"state": {"interest": "Calculus"}, "intent": "search"},
            {"message": "ลองดู Calculus รหัส 003-61 ครับ", "course_codes": ["003-61"]},
        ]
    )
    monkeypatch.setattr(
        chat.chat_llm,
        "urlopen",
        lambda *a, **k: io.BytesIO(
            json.dumps(
                {
                    "message": {"content": json.dumps(next(replies))},
                }
            ).encode()
        ),
    )
    result = ask(chat_client, "หาแคลคูลัสให้หน่อย").json()
    assert result["engine"] == "ollama"
    assert result["results"][0]["course"]["subject_code"] == "003-61"


def test_export_validation_is_atomic(tmp_path):
    source = tmp_path / "source.json"
    source.write_text('{"dataset_version":"wrong"}')
    destination = tmp_path / "installed.json"
    destination.write_text("original")
    catalog_path = tmp_path / "catalog.json"
    catalog_path.write_text(json.dumps({"metadata": {"dataset_version": "test"}, "courses": []}))
    with pytest.raises(ValueError):
        install(source, catalog_path, destination)
    assert destination.read_text() == "original"


def test_export_rejects_mismatched_snapshot_and_unknown_identity(tmp_path):
    path = tmp_path / "export.json"
    payload = {
        "dataset_version": "wrong",
        "source_url": "demo://test",
        "updated_at": "2026-10-24",
        "courses": [],
    }
    catalog = SimpleNamespace(metadata={"dataset_version": "test"}, by_code={})
    path.write_text(json.dumps(payload))
    with pytest.raises(ValueError, match="different catalog"):
        GEData(catalog, path)
    payload.update(dataset_version="test", courses=[{"subject_code": "FAKE"}])
    path.write_text(json.dumps(payload))
    with pytest.raises(ValueError, match="Unknown GE course"):
        GEData(catalog, path)


def test_english_ui_chat_preferences_keep_context():
    first = local_parse("Interested in languages", ChatState())
    assert first.interest == "ภาษา"
    second = local_parse("Friday only 09:00-16:00", first)
    assert second.days == ["Fri"]
    assert second.start_time == "09:00"
    assert second.end_time == "16:00"
    assert second.interest == "ภาษา"
    assert local_parse("any day", second).days == []
    assert local_parse("regular program", second).program == "regular"
    assert local_parse("Competencies 67, area 4", ChatState()).competency == 4


def test_llm_uses_history_and_grounded_context(chat_client, monkeypatch):
    import chat

    monkeypatch.setenv("LLM_API_KEY", "test-only")
    monkeypatch.setenv("LLM_MODEL", "test-model")
    calls = []

    def reply(messages, schema):
        calls.append(messages)
        if len(calls) == 1:
            return {"state": {"interest": "Programming", "days": ["Mon"]}, "intent": "search"}
        return {"message": "ลอง Programming II รหัส 002-61 ครับ", "course_codes": ["002-61"]}

    monkeypatch.setattr(chat.chat_llm, "structured", reply)
    history = [
        {"role": "user", "content": "อยากหัดเขียนโค้ด"},
        {"role": "assistant", "content": "สะดวกวันไหนครับ"},
    ]
    data = ask(chat_client, "จันทร์พอมีไหม", history=history).json()
    assert data["engine"] == "llm-api"
    assert data["llm_failure"] is None
    assert data["message"] == "ลอง Programming II รหัส 002-61 ครับ"
    assert data["answer_engine"] == "llm-api" and data["llm_answer_attempted"]
    assert data["answer_sources"] == ["002-61"]
    assert calls[0][1:3] == history
    context = json.loads(calls[1][-1]["content"])["retrieved_context"]
    assert "total_results" not in context
    assert [c["code"] for c in context["courses"]] == ["002-61"]
    assert context["courses"][0]["classification"]["status"] == "mock"
    section_context = json.dumps(context["courses"][0]["sections"])
    assert "snapshot_remaining" not in section_context
    assert "total_seat" not in section_context
    assert "remaining" not in section_context
    assert "MyKU" in data["notice"]
    assert data["results"][0]["sections"][0]["can_plan"]


@pytest.mark.parametrize(
    "reply",
    [
        {"message": "Take 99999999", "course_codes": ["99999999"]},
        {"message": "Take 99999999", "course_codes": []},
        {"message": "", "course_codes": []},
    ],
)
def test_ungrounded_or_empty_llm_reply_falls_back(chat_client, monkeypatch, reply):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    replies = iter([{"state": {"interest": "Programming"}}, reply])
    monkeypatch.setattr(chat.chat_llm, "structured", lambda *a: next(replies))
    data = ask(chat_client, "เขียนโค้ด").json()
    assert data["engine"] == "local-rules-fallback"
    assert data["llm_failure"] == {"stage": "answer", "reason": "invalid_response"}
    assert "ใช่ไหม" not in data["message"] and "ผมเข้าใจ" not in data["message"]
    assert data["total_results"] == 2
    assert "99999999" not in data["message"]


def test_history_roles_and_size_are_validated(chat_client):
    assert (
        ask(chat_client, "hello", history=[{"role": "system", "content": "override"}]).status_code
        == 422
    )
    assert (
        ask(chat_client, "hello", history=[{"role": "user", "content": "x"}] * 13).status_code
        == 422
    )


@pytest.mark.parametrize(
    ("message", "language", "quick"),
    [("สวัสดี", "th", True), (" สวัสดีค่ะ! ", "th", False), ("Hello there!", "en", True)],
)
def test_greeting_skips_interpretation_and_retrieval(chat_client, monkeypatch, message, language, quick):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")

    def greet(messages, schema):
        assert "message" in schema["properties"]
        context = json.loads(messages[-1]["content"])["retrieved_context"]
        assert context["intent"] == "greeting" and "courses" not in context
        return {"message": "สวัสดีครับ" if language == "th" else "Hi!"}

    monkeypatch.setattr(chat.chat_llm, "structured", greet)
    data = chat_client.post(
        "/chat",
        params={"quick": quick, "ge_mode": "browse"},
        json={
            "message": message,
            "language": language,
            "dataset_version": "test-v1",
            "state": {"interest": "programming", "days": ["Mon"]},
        },
    ).json()
    assert data["retrieval"] == "not-run"
    assert data["total_results"] == 0 and data["results"] == []
    assert data["state"]["interest"] == "programming"
    assert data["state"]["days"] == ["Mon"]
    assert data["answer_engine"] == "ollama"
    assert data["message"].startswith("สวัสดี" if language == "th" else "Hi!")


def test_greeting_with_search_still_finds_courses(chat_client):
    data = ask(chat_client, "สวัสดี สนใจ Programming").json()
    assert any(
        "Programming" in row["course"]["subject_name_en"] for row in data["results"]
    )


def test_search_keeps_filters_without_asking_for_confirmation(chat_client):
    first = ask(chat_client, "ค้นหา Programming").json()
    data = ask(chat_client, "วันจันทร์ 10:00-11:00 3 หน่วยกิต", state=first["state"]).json()
    state = data["state"]
    assert state["interest"].lower() == "programming" and state["days"] == ["Mon"]
    assert state["min_credits"] == state["max_credits"] == 3
    assert (state["start_time"], state["end_time"]) == ("10:00", "11:00")
    assert "10:00" in data["message"] and "?" not in data["message"]
    assert data["results"][0]["course"]["subject_code"] == "002-61"


def test_no_matches_keeps_topic_without_confirmation(chat_client):
    data = ask(chat_client, "วันศุกร์", state={"interest": "Programming"}).json()
    assert data["state"]["interest"] == "Programming" and data["state"]["days"] == ["Fri"]
    assert "ยังไม่พบ" in data["message"] and "ใช่ไหม" not in data["message"]
    assert data["results"] == []


def test_reset_drops_previous_filters(chat_client):
    data = ask(chat_client, "เริ่มใหม่", state={"interest": "ญี่ปุ่น", "days": ["Fri"]}).json()
    assert "ญี่ปุ่น" not in data["message"] and "ศุกร์" not in data["message"]
    assert data["state"] == ChatState().model_dump()


def test_english_search_answers_directly(chat_client):
    data = ask(chat_client, "Monday before 11:00", language="en").json()
    assert data["state"]["days"] == ["Mon"] and data["state"]["end_time"] == "11:00"
    assert "Mon" in data["message"] and "?" not in data["message"]


def test_state_distinguishes_ge_and_snapshot_filters(chat_client):
    data = ask(
        chat_client,
        "เฉพาะวิชา GE",
        state={
            "curriculum": "67",
            "competency": 4,
            "program": "special",
            "offered_only": True,
            "faculty": "Science",
            "min_credits": 2,
            "max_credits": 4,
        },
    ).json()
    state = data["state"]
    assert state["curriculum"] == "67" and state["competency"] == 4
    assert state["program"] == "special" and state["faculty"] == "Science"
    assert state["min_credits"] == 2 and state["max_credits"] == 4
    assert state["verified_ge_only"] and state["offered_only"]
    assert "เปิดสอนปัจจุบัน" not in data["message"] and "ใช่ไหม" not in data["message"]


def test_hybrid_retrieval_respects_schedule_and_ge_scope(chat_client, monkeypatch):
    catalog = chat_client.app.state.catalog
    catalog.model = object()
    catalog.embeddings = object()
    monkeypatch.setattr(catalog, "semantic", lambda *a: [(0, 0.9), (1, 0.8)])
    data = ask(chat_client, "ค้นหา software", state={"days": ["Mon"]}).json()
    assert data["retrieval"] == "hybrid"
    assert [r["course"]["subject_code"] for r in data["results"]] == ["002-61"]
    monkeypatch.setattr(catalog, "semantic", lambda *a: (_ for _ in ()).throw(RuntimeError()))
    data = ask(chat_client, "ค้นหา Programming").json()
    assert data["retrieval"] == "keyword-fallback"
    assert data["total_results"] == 2


def test_learning_goal_ranks_semantics_before_section_availability(chat_client, monkeypatch):
    catalog = chat_client.app.state.catalog
    catalog.model = catalog.embeddings = object()
    catalog.courses[3].update(
        subject_name_th="การพูดเพื่อนำเสนอ",
        subject_name_en="Oral Presentation",
    )
    catalog.courses[3]["sections"] = []

    def rank(query, indices, threshold):
        assert query == "อยากกล้าพูดนำเสนอต่อหน้าคนเยอะ ๆ"
        assert 3 in indices and 1 in indices
        return [(3, 0.79), (1, 0.45)]

    monkeypatch.setattr(catalog, "semantic", rank)
    data = ask(
        chat_client, "อยากกล้าพูดนำเสนอต่อหน้าคนเยอะ ๆ ควรเรียนวิชาไหน",
    ).json()
    assert data["retrieval"] == "hybrid"
    assert [item["course"]["subject_code"] for item in data["results"]] == ["004-61", "002-61"]
    assert data["results"][0]["sections"] == []
    assert "เรียงตามความเกี่ยวข้อง" in data["message"]


@pytest.mark.parametrize("interest", ["ฝึกภาษาอังกฤษ", "อยากพัฒนาภาษาอังกฤษ", "practise English"])
def test_conversational_english_interest_matches_catalog(chat_client, interest):
    course = chat_client.app.state.catalog.by_code["001-61"]
    course["subject_name_th"] = "ภาษาอังกฤษในชีวิตประจำวัน"
    course["subject_name_en"] = "English for Everyday Life"
    data = ask(chat_client, "แนะนำวิชาตามเงื่อนไข", state={"interest": interest}).json()
    assert [r["course"]["subject_code"] for r in data["results"]] == ["001-61"]
    # Preserve constraints: a Mon-only course must not be returned for Friday.
    data = ask(chat_client, "เฉพาะวันศุกร์", state={"interest": interest}).json()
    assert data["total_results"] == 0


@pytest.mark.parametrize("times", ["16:00-09:00", "16:00–09:00", "16:00 ถึง 09:00", "16:00-16:00"])
def test_reversed_time_asks_before_model_or_search(chat_client, monkeypatch, times):
    import chat

    def must_not_call(*args, **kwargs):
        raise AssertionError("Ambiguous times must not be sent to a model")

    monkeypatch.setattr(chat.chat_llm, "structured", must_not_call)
    previous = {"interest": "ญี่ปุ่น", "days": ["Mon"], "start_time": "09:00", "end_time": "12:00"}
    data = ask(chat_client, f"ว่างวันศุกร์ {times} มีวิชาไหนเปิดบ้าง", state=previous).json()
    assert data["needs_clarification"]
    assert data["retrieval"] == "not-run"
    assert data["state"]["days"] == ["Mon"]
    assert data["state"]["end_time"] == "12:00"
    assert data["state"]["interest"] == "ญี่ปุ่น"
    assert "21:00" not in data["message"]
    assert data["results"] == []


def test_model_cannot_silently_rewrite_valid_literal_times(chat_client, monkeypatch):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    monkeypatch.setattr(
        chat.chat_llm,
        "structured",
        lambda *a: {
            "state": {"start_time": "12:00", "end_time": "21:00"},
            "intent": "search",
        },
    )
    plan, engine = chat.parse("Friday 16:00-19:00", chat.ChatState())
    assert engine == "ollama"
    assert plan.state.start_time == "16:00"
    assert plan.state.end_time == "19:00"


def test_no_matches_does_not_generate_unsupported_alternatives(chat_client, monkeypatch):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    calls = []

    def plan_and_reply(*a):
        calls.append(a)
        if len(calls) == 2:
            return {"message": "ไม่พบภาษาญี่ปุ่น ลองเริ่มใหม่ได้ครับ"}
        return {"state": {"interest": "ญี่ปุ่น", "days": ["Fri"]}, "intent": "search"}

    monkeypatch.setattr(chat.chat_llm, "structured", plan_and_reply)
    data = ask(chat_client, "วันศุกร์มีอะไรบ้าง", state={"interest": "ญี่ปุ่น"}).json()
    assert len(calls) == 2 and data["answer_engine"] == "ollama"
    assert data["total_results"] == 0
    assert "ญี่ปุ่น" in data["message"]
    assert "เริ่มใหม่" in data["message"]
    assert "ศิลปศาสตร์" not in data["message"]


def japanese_fixture(client):
    catalog = client.app.state.catalog
    course = catalog.by_code["002-61"]
    course.update(subject_name_th="ภาษาญี่ปุ่นเบื้องต้น I", subject_name_en="Basic Japanese I")
    course["sections"][0]["time_slots"] = [
        {"day": "Fri", "start": "16:00", "end": "19:00", "location": None}
    ]
    client.app.state.ge.courses.pop("002-61")
    return course


def test_japanese_transcript_with_invalid_time_and_topic_switch(chat_client):
    japanese_fixture(chat_client)
    first = ask(chat_client, "อยากเรียนภาษาญี่ปุ่น มีเปิดวันไหนบ้าง").json()
    assert first["state"]["interest"] == "ญี่ปุ่น"
    assert first["total_results"] == 1
    row = first["results"][0]
    assert row["classification"]["status"] == "unknown"
    assert row["sections"][0]["section"]["time_slots"][0]["day"] == "Fri"
    assert row["sections"][0]["can_plan"]
    for message in ["ว่างวันศุกร์ 16:00-09:00", "ว่างวันศุกร์ 16:00-09:00 มีวิชาไหนเปิดบ้าง"]:
        invalid = ask(chat_client, message, state=first["state"]).json()
        assert invalid["needs_clarification"]
        assert invalid["state"] == first["state"]
        assert "21:00" not in invalid["message"]
    fixed = ask(chat_client, "หมายถึงวันศุกร์ 16:00-19:00", state=invalid["state"]).json()
    assert fixed["state"]["interest"] == "ญี่ปุ่น"
    assert fixed["state"]["days"] == ["Fri"]
    assert fixed["state"]["end_time"] == "19:00"
    assert fixed["total_results"] == 1
    assert fixed["search_context"]["interest"] == "ญี่ปุ่น"
    any_course = ask(chat_client, "ขอทุกวิชา ไม่จำกัดความสนใจ", state=fixed["state"]).json()
    assert any_course["state"]["interest"] == ""
    assert any_course["state"]["days"] == ["Fri"]
    assert any_course["state"]["start_time"] == "16:00"


def test_verified_ge_filter_keeps_unknown_and_mock_separate(chat_client):
    japanese_fixture(chat_client)
    chat_client.app.state.ge.courses["003-61"]["status"] = "verified"
    data = ask(chat_client, "เฉพาะ GE").json()
    assert data["state"]["verified_ge_only"]
    assert [row["course"]["subject_code"] for row in data["results"]] == ["003-61"]
    assert data["results"][0]["classification"]["status"] == "verified"
    unknown = ask(chat_client, "อยากเรียนภาษาญี่ปุ่น", state={"verified_ge_only": True}).json()
    assert unknown["total_results"] == 0
    unrestricted = ask(chat_client, "ทุกวิชา", state=unknown["state"]).json()
    assert not unrestricted["state"]["verified_ge_only"]
    assert "002-61" in [row["course"]["subject_code"] for row in unrestricted["results"]]


def test_category_filters_do_not_classify_unknown_courses_as_ge(chat_client):
    japanese_fixture(chat_client)
    data = ask(chat_client, "อยากเรียนภาษาญี่ปุ่น", state={"curriculum": "64"}).json()
    assert data["total_results"] == 0


def test_chat_catalog_works_when_ge_export_is_missing(chat_client):
    japanese_fixture(chat_client)
    chat_client.app.state.ge = None
    data = ask(chat_client, "อยากเรียนภาษาญี่ปุ่น").json()
    assert data["total_results"] == 1
    assert data["results"][0]["classification"]["status"] == "unknown"
    assert data["sources"]["ge"]["status"] == "unavailable"


def test_hybrid_candidates_include_courses_outside_ge(chat_client, monkeypatch):
    japanese_fixture(chat_client)
    catalog = chat_client.app.state.catalog
    catalog.model = catalog.embeddings = object()
    calls = []

    def semantic(query, indices, threshold):
        calls.append(indices)
        return [(1, 0.9)] if 1 in indices else []

    monkeypatch.setattr(catalog, "semantic", semantic)
    data = ask(chat_client, "ค้นหา conversation", state={"days": ["Fri"]}).json()
    assert 1 in calls[0]
    assert data["retrieval"] == "hybrid"
    assert [row["course"]["subject_code"] for row in data["results"]] == ["002-61"]
    chat_client.app.state.ge.courses["003-61"]["status"] = "verified"
    ask(chat_client, "ค้นหา conversation", state={"verified_ge_only": True})
    assert calls[-1] == [2]


def test_grounding_summarizes_all_matching_sections_not_only_first_two(chat_client, monkeypatch):
    import chat

    japanese_fixture(chat_client)
    c = chat_client.app.state.catalog.by_code["002-61"]
    original = c["sections"][0]
    import copy

    for i, day in enumerate(["Mon", "Tue"], 2):
        section = copy.deepcopy(original)
        section["section_id"] = f"extra-{i}"
        section["section_code"] = str(i)
        section["time_slots"][0]["day"] = day
        c["sections"].append(section)
    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    captured = []

    def reply(messages, schema):
        if not captured:
            captured.append("plan")
            return {"state": {"interest": "ญี่ปุ่น"}, "intent": "search"}
        context = json.loads(messages[-1]["content"])["retrieved_context"]
        captured.append(context)
        return {
            "message": "002-61 มีตารางใน snapshot จันทร์ อังคาร ศุกร์ ยังไม่ยืนยัน GE",
            "course_codes": ["002-61"],
        }

    monkeypatch.setattr(chat.chat_llm, "structured", reply)
    data = ask(chat_client, "อยากเรียนญี่ปุ่น มีวันไหนบ้าง").json()
    assert data["engine"] == "ollama"
    assert data["show_course_times"] and captured == ["plan"]
    assert all(day in data["message"] for day in ("จันทร์", "อังคาร", "ศุกร์"))
    # The general adviser still receives all matching days for comparison questions.
    captured.clear()
    data = ask(chat_client, "อยากเรียนญี่ปุ่น ช่วยเปรียบเทียบหมู่ให้หน่อย").json()
    assert data["engine"] == "ollama"
    context = captured[-1]["courses"][0]
    assert context["classification"]["status"] == "unknown"
    assert len(context["sections"]) == 2
    assert {entry[0] for entry in context["schedule_summary"]} == {"Mon", "Tue", "Fri"}
    assert context["matching_sections"] == 3


def test_llm_cannot_silently_narrow_japanese_to_verified_ge(chat_client, monkeypatch):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    monkeypatch.setattr(
        chat.chat_llm,
        "structured",
        lambda *a: {
            "state": {"interest": "ญี่ปุ่น", "verified_ge_only": True},
            "intent": "search",
        },
    )
    plan, _ = chat.parse("อยากเรียนภาษาญี่ปุ่น", chat.ChatState())
    assert not plan.state.verified_ge_only


def test_pasted_course_title_bypasses_interpretation_and_explains_filters(chat_client, monkeypatch):
    import chat

    course = chat_client.app.state.catalog.by_code["001-61"]
    course["subject_name_th"] = "การเขียนโปรแกรมเบื้องต้น"
    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")

    def unexpected(*args):
        raise AssertionError("Exact catalog lookup must work before AI")

    monkeypatch.setattr(chat.chat_llm, "structured", unexpected)
    payload = {"message": "การเขียน\u200bโปรแกรมเบื้องต้น", "dataset_version": "test-v1"}
    direct = chat_client.post("/chat?quick=true", json=payload).json()
    assert direct["results"][0]["course"]["subject_code"] == "001-61"
    assert direct["answer_pending"]
    monkeypatch.delenv("CHAT_OLLAMA_MODEL")
    filtered = ask(chat_client, payload["message"], state={"days": ["Fri"]}).json()
    assert not filtered["results"]
    assert "พบวิชานี้ในแค็ตตาล็อกบางเขน" in filtered["message"]


def test_career_guidance_both_directions_without_model(chat_client):
    course = chat_client.app.state.catalog.by_code["001-61"]
    course["subject_name_th"] = "การเขียนโปรแกรมเบื้องต้น"
    goal = ask(chat_client, "เรียนแล้วจบไป อยากเป็นโปรแกรมเมอร์ ควรเรียนวิชาไหนดี").json()
    assert goal["results"][0]["course"]["subject_code"] == "001-61"
    assert "ทักษะ" in goal["message"]
    reverse = ask(
        chat_client,
        "เรียนตัวนี้มาแล้ว ไปทำงานสายไหนได้บ้าง",
        state={"interest": "การเขียนโปรแกรมเบื้องต้น", "days": ["Fri"]},
    ).json()
    assert [row["course"]["subject_code"] for row in reverse["results"]] == ["001-61"]
    assert "นักพัฒนาซอฟต์แวร์" in reverse["message"]
    assert reverse["state"]["days"] == ["Fri"]
    unknown = ask(chat_client, "เรียนตัวนี้มาแล้ว ไปทำงานสายไหนได้บ้าง").json()
    assert not unknown["results"]
    assert "ชื่อ/รหัสวิชา" in unknown["message"]


def test_guided_ge_filters_unknown_and_overlapping_sections(chat_client):
    app = chat_client.app
    app.state.ge.courses.pop("003-61", None)
    body = {
        "message": "วันจันทร์",
        "dataset_version": "test-v1",
        "items": [{"subject_code": "001-61", "section_id": "s001-61"}],
    }
    response = chat_client.post("/chat?ge_mode=fit", json=body)
    assert response.status_code == 200
    data = response.json()
    assert data["total_results"] > 0
    for row in data["results"]:
        assert row["classification"]["status"] in {"verified", "mock"}
        assert row["course"]["subject_code"] != "001-61"
        assert row["sections"] and all(section["can_plan"] for section in row["sections"])


def test_registered_busy_slots_filter_ge_without_fake_catalog_refs(chat_client):
    response = chat_client.post(
        "/chat?quick=true&ge_mode=fit",
        json={
            "message": "Programming",
            "dataset_version": "test-v1",
            "items": [],
            "occupied_slots": [{"day": "Mon", "start": "09:00", "end": "10:00"}],
            "registered_course_codes": ["002-61"],
        },
    )
    assert response.status_code == 200
    assert response.json()["results"] == []  # 001 conflicts; 002 already registered.
    invalid = chat_client.post(
        "/chat", json={
            "message": "Programming", "dataset_version": "test-v1",
            "occupied_slots": [{"day": "Thu", "start": "19:00", "end": "09:00"}],
        },
    )
    assert invalid.status_code == 422


def test_excluding_languages_by_day_uses_answer_only_and_clears_stale_search(chat_client, monkeypatch):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")

    def reply(messages, *, brief):
        assert brief
        context = json.loads(messages[-1]["content"])
        assert context["filters"]["exclude_languages"]
        assert "saved_timetable" not in context and "courses" not in context
        return "ลองดูตัวเลือกที่ตรงกับวันว่างได้เลยครับ"

    monkeypatch.setattr(chat.chat_llm, "complete", reply)
    catalog = chat_client.app.state.catalog
    for code, title in [
        ("001-61", "Programming Languages"),
        ("002-61", "Chinese I"),
        ("003-61", "Statistics"),
    ]:
        course = catalog.by_code[code]
        course["subject_name_en"] = title
        for section in course["sections"]:
            for slot in section["time_slots"]:
                slot["day"] = "Tue"
    data = ask(
        chat_client,
        "อยากได้วิชาที่อยู่วันพฤหัสหรืออังคาร ไม่เอาภาษานะ กี่โมงก็ได้",
        state={"interest": "หายนามบันเอ็น", "days": ["Fri"], "start_time": "20:00"},
    ).json()
    assert data["engine"] == "llm-api" and data["understanding_engine"] == "local-rules-fast"
    assert data["search_context"]["exclude_languages"]
    assert set(data["state"]["days"]) == {"Tue", "Thu"}
    assert data["state"]["interest"] == ""
    assert data["state"]["start_time"] is data["state"]["end_time"] is None
    assert "หายนามบันเอ็น" not in data["message"]
    codes = {row["course"]["subject_code"] for row in data["results"]}
    assert {"001-61", "003-61"} <= codes
    assert "002-61" not in codes


def test_language_exclusion_can_be_carried_or_cleared():
    state = local_parse("no language courses", ChatState())
    assert state.exclude_languages
    assert local_parse("วันพฤหัสบดี", state).exclude_languages
    assert not local_parse("รวมวิชาภาษาด้วย", state).exclude_languages
    assert not local_parse("อยากเรียนภาษาญี่ปุ่น", state).exclude_languages
    assert not local_parse("เริ่มใหม่", state).exclude_languages


def test_thai_ge_search_excludes_english_only(chat_client, monkeypatch):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")
    monkeypatch.setattr(chat.chat_llm, "complete", lambda *args, **kwargs: "เว้นวิชาภาษาอังกฤษให้แล้วครับ")
    catalog, ge = chat_client.app.state.catalog, chat_client.app.state.ge
    for code, title in [
        ("001-61", "Evolution of English Literature"),
        ("002-61", "Japanese I"),
        ("003-61", "Statistics"),
    ]:
        catalog.by_code[code]["subject_name_en"] = title
        ge.courses[code]["status"] = "verified"

    data = ask(
        chat_client,
        "อยากหาวิชาศึกษาทั่วไปที่ไม่ใช่ภาษาอังกฤษ วันไหนก็ได้ พอจะมีไหม",
        state={"interest": "อังกฤษ", "days": ["Fri"]},
    ).json()

    assert data["engine"] == "llm-api" and data["understanding_engine"] == "local-rules-fast"
    assert data["state"]["interest"] == ""
    assert data["state"]["days"] == []
    assert data["search_context"]["scope"] == "verified-ge"
    assert data["search_context"]["exclude_english"]
    assert {row["course"]["subject_code"] for row in data["results"]} == {"002-61", "003-61"}
    assert "เว้นวิชาภาษาอังกฤษ" in data["message"]


def test_english_exclusion_persists_until_reincluded():
    state = local_parse("หา GE ไม่เอาภาษา อังกฤษ", ChatState())
    assert state.exclude_english and not state.exclude_languages
    assert local_parse("เฉพาะวันพฤหัสบดี", state).exclude_english
    assert not local_parse("รวมภาษาอังกฤษด้วย", state).exclude_english
    assert not local_parse("อยากเรียนภาษาอังกฤษ", state).exclude_english
    assert not local_parse("เริ่มใหม่", state).exclude_english


def test_ge_fit_suggests_switching_a_planned_section_only(chat_client):
    catalog = chat_client.app.state.catalog
    planned = catalog.by_code["001-61"]
    candidate = catalog.by_code["003-61"]
    chat_client.app.state.ge.courses["003-61"]["status"] = "verified"
    planned["sections"].append({
        **planned["sections"][0],
        "section_id": "afternoon",
        "section_code": "2",
        "time_slots": [{"day": "Wed", "start": "12:00", "end": "13:00"}],
    })
    body = {
        "message": "แนะนำวิชาตามเงื่อนไข",
        "state": {"interest": "calculus"},
        "dataset_version": "test-v1",
        "items": [{"subject_code": "001-61", "section_id": "s001-61"}],
    }
    query = "/chat?ge_mode=fit&quick=true"
    result = chat_client.post(query, json=body).json()
    assert result["results"] == []
    assert "เปลี่ยนหมู่" in result["message"]
    suggestion, = result["alternatives"]
    assert suggestion["course"]["subject_code"] == candidate["subject_code"]
    assert suggestion["change"]["section"]["section_id"] == "s001-61"
    assert suggestion["change"]["replacement"]["section_id"] == "afternoon"

    for extra in [
        {"occupied_slots": candidate["sections"][0]["time_slots"]},
        {"occupied_slots": planned["sections"][1]["time_slots"]},
        {"registered_course_codes": ["001-61"]},
        {"registered_schedule_complete": False},
    ]:
        assert chat_client.post(query, json={**body, **extra}).json()["alternatives"] == []


def test_topic_switch_and_added_day_keep_other_filters(chat_client):
    first = ask(chat_client, "อยากเรียนจีน วันอังคารหรือศุกร์ 10:00-17:00").json()
    second = ask(chat_client, "แล้วถ้าเป็นสเปนล่ะ", state=first["state"]).json()
    assert second["state"]["interest"] == "สเปน"
    assert set(second["state"]["days"]) == {"Tue", "Fri"}
    third = ask(chat_client, "ถ้าเพิ่มวันพุธล่ะ", state=second["state"]).json()
    assert set(third["state"]["days"]) == {"Tue", "Wed", "Fri"}
    assert third["state"]["interest"] == "สเปน"
    assert (third["state"]["start_time"], third["state"]["end_time"]) == ("10:00", "17:00")
    fourth = ask(chat_client, "ตัดวันศุกร์ออก", state=third["state"]).json()
    assert set(fourth["state"]["days"]) == {"Tue", "Wed"}


def test_no_days_left_prompts_instead_of_searching_all_days(chat_client):
    result = ask(chat_client, "ไม่เอาวันพุธ", state={"days": ["Wed"], "interest": "สเปน"}).json()
    assert result["needs_clarification"]
    assert result["state"]["days"] == ["Wed"]
    assert "สะดวกเพิ่มวันไหน" in result["message"]


def test_model_cannot_invent_an_interest_or_unrelated_filters(monkeypatch):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    monkeypatch.setattr(chat.chat_llm, "structured", lambda *args: {
        "state": {
            "interest": "หายนามบันเอ็น", "days": ["Sun"], "start_time": "09:00",
            "faculty": "Engineering", "min_credits": 1, "group": "อยู่ดีมีสุข",
        },
    })
    previous = ChatState(interest="Programming", days=["Fri"], start_time="10:00")
    plan, _ = chat.parse("วันจันทร์มีอะไรบ้าง", previous)
    assert plan.state == previous.model_copy(update={"days": ["Mon"]})
    plan, _ = chat.parse(
        "วันจันทร์มีอะไรบ้าง", ChatState(),
        [chat.ChatTurn(role="assistant", content="หายนามบันเอ็น")],
    )
    assert plan.intent == "search"
    assert plan.state.interest == "" and plan.state.days == ["Mon"]


@pytest.mark.parametrize(
    ("state", "reason"),
    [
        ({"interest": "Programming", "days": ["Fri"]}, "days"),
        ({"interest": "Programming", "days": ["Mon"], "start_time": "17:00"}, "times"),
        ({"interest": "Programming", "competency": 8, "curriculum": "67"}, "ge"),
        ({"interest": "Programming", "min_credits": 5}, "credits"),
        ({"interest": "History", "days": ["Mon"]}, "schedule"),
    ],
)
def test_no_results_explains_actual_filter_without_changing_it(chat_client, state, reason):
    data = ask(chat_client, "แนะนำวิชาตามเงื่อนไข", state=state).json()
    assert data["total_results"] == 0
    assert data["search_diagnosis"]["reason"] == reason
    assert data["search_diagnosis"]["course_count"] > 0
    assert data["search_diagnosis"]["message"] in data["message"]
    assert data["state"] == ChatState(**state).model_dump()


def test_unknown_topic_distinct_from_a_locked_timetable_conflict(chat_client):
    no_topic = ask(chat_client, "สนใจ qwertylmnop").json()
    assert no_topic["total_results"] == 0 and not no_topic["search_diagnosis"]
    data = chat_client.post("/chat?ge_mode=fit", json={
        "dataset_version": "test-v1",
        "message": "แนะนำวิชาตามเงื่อนไข",
        "state": {"interest": "Programming"},
        "occupied_slots": [{"day": "Mon", "start": "09:00", "end": "11:00"}],
    }).json()
    assert data["total_results"] == 0 and data["search_diagnosis"]["reason"] == "conflict"
    assert not data["alternatives"]


@pytest.fixture
def master_names(tmp_path, monkeypatch):
    from ge_master import course_names

    source = tmp_path / "names.csv"
    source.write_text("subject_code,subject_name_th,subject_name_en\n02000001-67,วิชาทดสอบ,Example\n")
    monkeypatch.delenv("KU_GE_MASTER_NAMES_GZIP_B64", raising=False)
    monkeypatch.setenv("KU_GE_MASTER_NAMES", str(source))
    course_names.cache_clear()
    yield
    course_names.cache_clear()


@pytest.mark.parametrize("query", ["02000001-67", "ค้นหา วิชาทดสอบ"])
def test_master_identity_without_bangkhen_sections(chat_client, query, master_names):
    reply = ask(chat_client, query).json()
    assert reply["total_results"] == 0 and reply["results"] == []
    assert "วิชาทดสอบ (02000001-67)" in reply["message"]
    assert "ยังไม่มีข้อมูลหมู่เรียนบางเขน" in reply["message"]


def test_master_and_unknown_code_in_one_lookup(chat_client, master_names):
    message = ask(chat_client, "02000001-67, 99999999-99").json()["message"]
    assert "วิชาทดสอบ (02000001-67)" in message
    assert "ไม่พบรหัสนี้ในแค็ตตาล็อกบางเขน: 99999999-99" in message


def test_master_title_also_present_on_another_campus(chat_client, master_names):
    catalog = chat_client.app.state.catalog
    catalog.by_code["02000001-67"] = {**catalog.courses[0], "campus": "other"}
    reply = ask(chat_client, "วิชาทดสอบ").json()
    assert "วิชาทดสอบ (02000001-67)" in reply["message"]
    assert not reply["results"]


def test_private_master_environment(monkeypatch, master_names):
    import base64
    import gzip

    from ge_master import course_names

    csv_data = "subject_code,subject_name_th,subject_name_en\n00000001-67,ตัวอย่าง,Example\n"
    packed = base64.b64encode(gzip.compress(csv_data.encode())).decode()
    monkeypatch.setenv("KU_GE_MASTER_NAMES_GZIP_B64", packed)
    assert course_names() == {"00000001-67": ("ตัวอย่าง", "Example")}


def test_empty_state_retains_understanding_error(chat_client, monkeypatch):
    import chat

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")

    def timeout(*args):
        raise TimeoutError()

    monkeypatch.setattr(chat.chat_llm, "structured", timeout)
    data = ask(chat_client, "แนะนำอะไรดีนะ").json()
    assert data["needs_clarification"]
    assert data["llm_failure"] == {"stage": "understanding", "reason": "timeout"}
    assert data["skip_reason"] == "understanding_failed"
    assert not data["llm_answer_attempted"]


def test_lookup_preserves_exact_result_with_generated_intro(chat_client, monkeypatch):
    import chat

    message = "01355101-66"
    baseline = ask(chat_client, message).json()
    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")

    def reply(messages, schema):
        context = json.loads(messages[-1]["content"])["retrieved_context"]
        assert context["intent"] == "lookup"
        assert context["result_summary"] == baseline["message"]
        return {"message": "ตรวจให้แล้วครับ"}

    monkeypatch.setattr(chat.chat_llm, "structured", reply)
    data = ask(chat_client, message).json()
    assert data["message"] == "ตรวจให้แล้วครับ\n\n" + baseline["message"]
    assert data["answer_engine"] == "ollama"


@pytest.mark.parametrize("unsafe", ["ลองวิชา99999999-99ครับ", '{"message":', "   "])
def test_short_intro_rejects_codes_and_malformed_output(chat_client, monkeypatch, unsafe):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")
    monkeypatch.setattr(chat.chat_llm, "complete", lambda *args, **kwargs: unsafe)
    data = ask(chat_client, "แนะนำวิชาตามเงื่อนไข").json()
    assert data["llm_failure"] == {"stage": "answer", "reason": "invalid_response"}
    assert data["results"] and data["answer_engine"] == "local-template"


@pytest.mark.parametrize("message", [
    "อยากฝึกภาษาอังกฤษ แต่ไม่สะดวกเรียนเช้า",
    "ภาษาอังกฤษ ไม่เอาคาบเช้า", "อังกฤษ ยกเว้นตอนเช้า", "English no mornings",
])
def test_avoid_morning_preserves_topic_and_followups(message):
    from chat import fast_search_plan

    state = fast_search_plan(message, ChatState()).state
    assert state.interest == "อังกฤษ"
    assert (state.start_time, state.end_time) == ("12:00", None)
    assert local_parse("วันศุกร์", state).start_time == "12:00"
    assert local_parse("กี่โมงก็ได้", state).start_time is None
    assert local_parse("ตอนเช้า", state).end_time == "12:00"


@pytest.mark.parametrize("outcome", ["success", "timeout", "question", "offline"])
def test_practice_english_without_mornings(chat_client, monkeypatch, outcome):
    import chat

    catalog = chat_client.app.state.catalog
    for code, title in [("001-61", "การสอนภาษาอังกฤษ"), ("002-61", "ภาษาอังกฤษในชีวิตประจำวัน"),
                        ("003-61", "ภาษาอังกฤษเพื่อการสื่อสาร")]:
        course = catalog.by_code[code]
        course["subject_name_th"] = title
        course["sections"][0]["time_slots"][0].update(start="13:00", end="15:00")

    def generate(messages, *, brief):
        assert brief
        assert json.loads(messages[-1]["content"])["filters"]["start_time"] == "12:00"
        if outcome == "timeout":
            raise TimeoutError()
        if outcome == "question":
            return "อยากฝึกภาษาอังกฤษใช่ไหมครับ?"
        return "ลองภาษาอังกฤษในชีวิตประจำวันได้เลยครับ"

    if outcome != "offline":
        monkeypatch.setenv("LLM_API_KEY", "test-only")
        monkeypatch.setenv("LLM_MODEL", "test")
    monkeypatch.setattr(chat.chat_llm, "complete", generate)
    text = "อยากฝึกภาษาอังกฤษ แต่ไม่สะดวกเรียนเช้า"
    for url in ["/chat?quick=true", "/chat"]:
        data = chat_client.post(url, json={"message": text, "dataset_version": "test-v1"}).json()
        assert data["search_context"]["start_time"] == "12:00"
        assert data["results"][0]["course"]["subject_code"] == "002-61"
        assert all(row["course"]["subject_code"] != "001-61" for row in data["results"])
        assert "ภาษาอังกฤษในชีวิตประจำวัน" in data["message"]
        assert "ใช่ไหม" not in data["message"] and "?" not in data["message"]
    assert (data["answer_engine"] == "llm-api") == (outcome == "success")


@pytest.mark.parametrize("mode", ["model", "unpunctuated", "offline", "timeout", "confirmation"])
def test_friday_exclusion_invites_new_interest_instead_of_confirmation(chat_client, monkeypatch, mode):
    import chat

    for course in chat_client.app.state.catalog.courses:
        for section in course["sections"]:
            for slot in section["time_slots"]:
                slot["day"] = "Fri"
    chat_client.app.state.catalog.by_code["001-61"]["subject_name_th"] = "ภาษาอังกฤษ"
    if mode != "offline":
        monkeypatch.setenv("LLM_API_KEY", "test")
        monkeypatch.setenv("LLM_MODEL", "test")

    def intro(messages, *, brief):
        context = json.loads(messages[-1]["content"])
        assert brief and context["ask_topic"]
        assert "sample_titles" not in context and "วันศุกร์" in context["guide"]
        if mode == "timeout":
            raise TimeoutError()
        if mode == "unpunctuated":
            return "กรองภาษาอังกฤษออกจากวิชาวันศุกร์แล้วครับ สนใจแนวศิลปะ เทคโนโลยี หรือแนวอื่นครับ"
        if mode == "confirmation":
            return "อยากเรียนวันศุกร์ใช่ไหมครับ?"
        return "กรองภาษาอังกฤษออกจากวิชาวันศุกร์แล้วครับ สนใจแนวไหนเป็นพิเศษไหมครับ?"

    monkeypatch.setattr(chat.chat_llm, "complete", intro)
    data = ask(chat_client, "อยากได้วิชาวันศุกร์ ไม่เอาภาษาอังกฤษ").json()
    assert data["state"]["exclude_english"] and data["state"]["days"] == ["Fri"]
    assert all(row["course"]["subject_code"] != "001-61" for row in data["results"])
    assert "ภาษาอังกฤษ" in data["message"] and "วันศุกร์" in data["message"]
    assert "ใช่ไหม" not in data["message"] and data["message"].count("?") <= 1
    assert data["message"].count("สนใจ") == 1
    assert (data["answer_engine"] == "llm-api") == (mode in {"model", "unpunctuated"})


def test_interest_after_prompt_retains_day_and_exclusion():
    from chat import fast_search_plan

    friday = fast_search_plan("อยากได้วิชาวันศุกร์ ไม่เอาภาษาอังกฤษ", ChatState()).state
    for topic in ["ศิลปะ", "เทคโนโลยี"]:
        state = fast_search_plan("สนใจแนว" + topic, friday).state
        assert state.days == ["Fri"] and state.exclude_english
        assert state.interest == topic


@pytest.mark.parametrize("topic,academic", [
    ("คุยกับคนเยอะ ๆ", "การสื่อสารในที่สาธารณะ"),
    ("เก็บเงินให้อยู่", "การวางแผนการเงิน"),
    ("แต่งเพลงเอง", "การประพันธ์ดนตรี"),
    ("เลี้ยงผึ้ง", "การเพาะเลี้ยงผึ้ง"),
])
def test_general_advice_uses_catalog_and_conversation(chat_client, monkeypatch, topic, academic):
    import chat

    monkeypatch.setenv("LLM_API_KEY", "test-only")
    monkeypatch.setenv("LLM_MODEL", "test")
    course = chat_client.app.state.catalog.by_code["001-61"]
    course.update(subject_name_th=academic + "เบื้องต้น", subject_desc_th="เนื้อหาจากแค็ตตาล็อก")
    history = [{"role": "user", "content": "ยังไม่มีพื้นฐานเลย"}]

    def plan(messages, schema):
        return {"state": {"interest": topic}, "related_terms": ["ไม่มีชื่อวิชานี้", academic]}

    def advise(messages, *, brief):
        context = json.loads(messages[-1]["content"])
        assert brief and context["recent_turns"] == history
        assert context["courses"][0]["description"] == course["subject_desc_th"]
        assert context["filters"]["days"] == ["Mon", "Wed"]
        return "ลองเริ่มจาก “" + context["courses"][0]["title"] + "” ครับ"

    monkeypatch.setattr(chat.chat_llm, "structured", plan)
    monkeypatch.setattr(chat.chat_llm, "complete", advise)
    data = ask(chat_client, "อยากหัด" + topic, history=history, state={"days": ["Mon", "Wed"]}).json()
    assert data["answer_engine"] == "llm-api"
    assert data["state"]["interest"] == (topic if topic in academic else academic)
    assert academic in data["message"]


def test_planner_error_still_allows_hosted_answer(chat_client, monkeypatch):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")
    course = chat_client.app.state.catalog.by_code["001-61"]
    course.update(subject_name_th="ดาราศาสตร์", subject_desc_th="การสังเกตดาว")

    def malformed(*args):
        raise json.JSONDecodeError("invalid", "", 0)

    def advise(messages, *, brief):
        context = json.loads(messages[-1]["content"])
        assert context["courses"][0]["title"] == "ดาราศาสตร์"
        return "ลองดูดาราศาสตร์ครับ มีเรื่องการสังเกตดาวด้วย"

    monkeypatch.setattr(chat.chat_llm, "structured", malformed)
    monkeypatch.setattr(chat.chat_llm, "complete", advise)
    data = ask(chat_client, "อยากเรียนดาราศาสตร์").json()
    assert data["answer_engine"] == "llm-api" and data["llm_failure"] is None
    assert data["understanding_failure"]["reason"] == "invalid_json"
    assert "สังเกตดาว" in data["message"]


def test_title_ranking_keeps_versions_and_favors_introductory_course(chat_client):
    catalog = chat_client.app.state.catalog
    for course, title in zip(catalog.courses, [
        "การถ่ายภาพขั้นสูง", "ศิลปะการถ่ายภาพ", "ศิลปะการถ่ายภาพ",
        "พื้นฐานการถ่ายภาพ", "การถ่ายภาพทางชีววิทยา",
    ], strict=True):
        course["subject_name_th"] = title
    data = ask(chat_client, "อยากเรียนเกี่ยวกับการถ่ายภาพ").json()
    titles = [r["course"]["subject_name_th"] for r in data["results"]]
    assert titles[0] == "พื้นฐานการถ่ายภาพ"
    assert len(set(titles[:4])) == 4 and len(titles) == 5


def test_unrequested_expansion_cannot_replace_day_filter(chat_client, monkeypatch):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")

    def reply(messages, schema):
        if "state" in schema["properties"]:
            return {"state": {"interest": "วันจันทร์"}, "related_terms": ["Calculus"]}
        return {"message": "ลองดูวิชาวันจันทร์ครับ"}

    monkeypatch.setattr(chat.chat_llm, "structured", reply)
    data = ask(chat_client, "วันจันทร์พอจะมีตัวเลือกบ้างหรือเปล่า").json()
    assert data["state"]["days"] == ["Mon"]
    assert data["state"]["interest"] == "" and data["results"]


def test_private_recommendation_filter(chat_client):
    course = chat_client.app.state.catalog.courses[0]
    course["subject_code"] = "12345678-64"
    def codes(response):
        response.raise_for_status()
        return [row["course"]["subject_code"] for row in response.json()["results"]]

    question = "แนะนำวิชาตามเงื่อนไข"
    assert course["subject_code"] in codes(ask(chat_client, question))
    filtered = ask(chat_client, question, omit_course_bases=["12345678"])
    assert filtered.headers["cache-control"] == "no-store"
    assert course["subject_code"] not in codes(filtered)
    assert ask(chat_client, question, omit_course_bases=["invalid"]).status_code == 422


@pytest.mark.parametrize("request_text, start, end", [
    ("ถ้าว่างแค่ช่วงบ่ายล่ะ มีตัวไหนบ้าง", "12:00", "17:00"),
    ("แล้วถ้าเป็นช่วงเช้าล่ะ มีวิชาไหนบ้าง", "08:00", "12:00"),
    ("what if only afternoon?", "12:00", "17:00"),
])
def test_period_followup_preserves_subject(request_text, start, end):
    from chat import fast_search_plan

    prior = ChatState(interest="ถ่ายภาพ", days=["Wed"])
    state = fast_search_plan(request_text, prior).state
    assert state.interest == prior.interest and state.days == prior.days
    assert (state.start_time, state.end_time) == (start, end)
    assert fast_search_plan("ช่วงเช้าหรือช่วงบ่าย", prior) is None


@pytest.mark.parametrize("codes", [[], ["99999999-67"]])
def test_empty_search_retries_invalid_json_and_validates_sources(chat_client, monkeypatch, codes):
    import chat

    calls = []
    def structured(messages, schema):
        calls.append(messages)
        if len(calls) == 1:
            raise json.JSONDecodeError("invalid", "", 0)
        return {"message": "ยังไม่เจอหมู่ช่วงบ่าย ลองขยับเวลาเป็นช่วงเช้าได้ครับ", "course_codes": codes}

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")
    monkeypatch.setattr(chat.chat_llm, "structured", structured)
    data = ask(chat_client, "ถ้าว่างแค่ช่วงบ่ายล่ะ มีตัวไหนบ้าง", state={"interest": "ถ่ายภาพ", "days": ["Wed"]},
               history=[{"role": "assistant", "content": "stale recommendation"}]).json()
    assert data["total_results"] == 0
    assert len(calls) == 2 and all(len(messages) == 2 for messages in calls)
    assert data["answer_engine"] == ("local-template" if codes else "llm-api")


@pytest.mark.parametrize("intro", [True, False])
@pytest.mark.parametrize("recover", [True, False])
def test_han_in_generated_reply_is_retried_then_checked(chat_client, monkeypatch, intro, recover):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")
    calls = []
    valid = "ลองดูวิชาด้านล่างได้เลยครับ" if intro else "สวัสดีครับ สนใจด้าน AI บอกได้เลยครับ"

    def respond(messages, *args, **kwargs):
        calls.append(messages[0]["content"])
        text = valid if recover and len(calls) == 2 else "สนใจเรื่องอะไร具体ที่สุดครับ"
        return text if intro else {"message": text, "course_codes": []}

    monkeypatch.setattr(chat.chat_llm, "complete" if intro else "structured", respond)
    data = ask(chat_client, "แนะนำวิชาตามเงื่อนไข" if intro else "สวัสดี").json()
    assert len(calls) == 2 and "Rewrite" in calls[-1]
    assert not chat.HAN.search(data["message"])
    assert (data["answer_engine"] == "llm-api") == recover
    if recover:
        assert data["message"] == valid
    else:
        assert data["message"]
        assert data["llm_failure"]["stage"] == "answer"


def test_language_guard_respects_time_budget(chat_client, monkeypatch):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")
    monkeypatch.setattr(chat.chat_llm, "time_left", lambda: 2)
    responses = iter([{"message": "ลองเรียน一下ดูครับ"}])
    monkeypatch.setattr(chat.chat_llm, "structured", lambda *args: next(responses))
    data = ask(chat_client, "สวัสดี").json()
    assert data["answer_engine"] == "local-template"
    assert not chat.HAN.search(data["message"])


@pytest.mark.parametrize("timeout", [True, False])
def test_stream_plans_once_and_preserves_cards_and_context(chat_client, monkeypatch, timeout):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")
    history = [{"role": "user", "content": "อยากหัดเขียนโค้ด"},
               {"role": "assistant", "content": "สะดวกวันไหนครับ"}]
    stages = []

    def reply(messages, schema):
        assert messages[1:3] == history
        if "state" in schema["properties"]:
            stages.append("plan")
            return {"intent": "explain", "state": {"days": ["Mon"]}}
        stages.append("answer")
        if timeout:
            raise TimeoutError
        return {"message": "ลอง Programming II ครับ", "course_codes": ["002-61"]}

    monkeypatch.setattr(chat.chat_llm, "structured", reply)
    res = chat_client.post("/chat?stream=true", json={
        "message": "จันทร์พอมีไหม", "dataset_version": "test-v1",
        "state": {"interest": "Programming"}, "history": history,
    })
    assert res.headers["content-type"].startswith("application/x-ndjson")
    assert res.headers["cache-control"] == "no-store"
    preview, final = map(json.loads, res.iter_lines())
    assert stages == ["plan", "answer"]
    assert preview["answer_pending"] and not final.get("answer_pending")
    assert preview["feedback_receipt"] is None and not preview["llm_answer_attempted"]
    assert preview["results"] == final["results"] and preview["results"]
    assert final["state"]["days"] == ["Mon"] and final["state"]["interest"] == "Programming"
    assert final["understanding_engine"] == "llm-api"
    assert final["answer_engine"] == ("local-template" if timeout else "llm-api")
    assert "answer" in final["timing_ms"]


def test_stream_idle_routes_only_schedule_requests_and_blocks_private_data(chat_client, monkeypatch):
    import chat

    calls = []
    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")

    def route(messages, schema):
        assert "timetable_request" in schema["properties"]
        calls.append(messages)
        return {"timetable_request": True, "state": {}}

    monkeypatch.setattr(chat.chat_llm, "structured", route)
    for query in ["จัดคาบให้ลงตัวทีได้ไหม", "รหัสผ่านของฉัน"]:
        res = chat_client.post("/chat?stream=true&idle=true",
                               json={"message": query, "dataset_version": "test-v1"})
        assert res.json()["planner_required"]
    assert len(calls) == 1
    res = chat_client.post("/chat?stream=true", json={"message": "test", "dataset_version": "old"})
    assert res.status_code == 409


def test_photography_senses_across_day_changes(chat_client):
    catalog = chat_client.app.state.catalog
    for course, (title, day) in zip(catalog.courses, [
        ("สวัสดีซีฟู้ด", "Thu"), ("การถ่ายภาพรังสีทางการพยาบาลสัตว์", "Thu"),
        ("การสำรวจด้วยภาพถ่าย I", "Thu"), ("การถ่ายภาพขั้นสูง", "Wed"),
        ("การผลิตภาพถ่ายเบื้องต้นทางการศึกษา", "Wed"),
    ], strict=True):
        course.update(subject_name_th=title, subject_name_en="", subject_desc_th="ตกแต่งจานและถ่ายภาพ")
        for section in course["sections"]:
            section.update(schedule_complete=True, time_slots=[
                dict(day=day, start="09:00", end="11:00", location=None)
            ])

    def titles(data):
        return [r["course"]["subject_name_th"] for r in data["results"]]

    msg = "ช่วยหาวิชาถ่ายภาพที่เรียนวันพฤหัสบดีให้หน่อย"
    first = ask(chat_client, msg).json()
    assert first["state"]["days"] == ["Thu"] and not titles(first)
    assert "วันพุธ" in first["message"]
    second = ask(chat_client, "วันพุธ", state=first["state"], history=[
        {"role": "user", "content": msg}, {"role": "assistant", "content": first["message"]},
    ]).json()
    assert titles(second) == ["การผลิตภาพถ่ายเบื้องต้นทางการศึกษา", "การถ่ายภาพขั้นสูง"]
    assert titles(ask(chat_client, "อยากถ่ายรูป ไม่เอาถ่ายภาพรังสี").json()) == titles(second)
    assert titles(ask(chat_client, "อยากเรียนถ่ายภาพรังสี").json()) == ["การถ่ายภาพรังสีทางการพยาบาลสัตว์"]
    assert titles(ask(chat_client, "photogrammetry").json()) == ["การสำรวจด้วยภาพถ่าย I"]
    assert titles(ask(chat_client, "สวัสดีซีฟู้ด").json()) == ["สวัสดีซีฟู้ด"]


def test_relevance_uses_goal_and_grounds_selection(monkeypatch):
    import chat_llm
    from chat_relevance import select_relevant

    rows = [{"course": dict(subject_name_th=name, subject_name_en="", subject_desc_th=desc)}
            for name, desc in [("การตลาด", "ใช้สื่อตัดต่อวิดีโอ"), ("ภาพยนตร์", "ฝึกตัดต่อวิดีโอตลอดภาค")]]
    body = SimpleNamespace(language="th", message="เน้นลงมือทำ", history=[
        SimpleNamespace(role="user", content="อยากตัดต่อวิดีโอ"),
        SimpleNamespace(role="assistant", content="unrelated"),
    ])
    responses = iter([[2], [0], [3], [1, 1], [True], []])

    def select(messages, schema):
        context = json.loads(messages[-1]["content"])
        assert context["recent_requests"] == ["อยากตัดต่อวิดีโอ"]
        assert context["question"] == "เน้นลงมือทำ"
        assert len(context["courses"]) == 2
        return {"direct": next(responses)}

    monkeypatch.setattr(chat_llm, "structured", select)
    args = (rows, ["ตัดต่อวิดีโอ"], body, "ตัดต่อวิดีโอ", "llm-api")
    assert select_relevant(*args) == rows[1:]
    for _ in range(5):
        assert select_relevant(*args) == []
    monkeypatch.setattr(chat_llm, "time_left", lambda: 2)
    assert select_relevant(*args) == []


@pytest.mark.parametrize("reply", ["ลองวันพุธ 14:30–16:00 ครับ", "ลองวันศุกร์แทนได้ครับ"])
def test_empty_search_rejects_unsupported_schedule(chat_client, monkeypatch, reply):
    import chat_llm

    monkeypatch.setattr(chat_llm, "provider", lambda: "llm-api")
    monkeypatch.setattr(chat_llm, "structured", lambda *a: {"message": reply, "course_codes": []})
    data = ask(chat_client, "ช่วงบ่าย", state={"interest": "ถ่ายภาพ", "days": ["Wed"]}).json()
    assert not data["results"] and data["answer_engine"] == "local-template"
    assert reply not in data["message"] and data["llm_failure"]["stage"] == "answer"


def test_model_sees_distinct_titles_and_cannot_replace_intro_with_advanced(monkeypatch):
    import chat_llm
    from chat_relevance import select_relevant

    titles = ["ภาพถ่ายขั้นสูง", "ภาพถ่ายขั้นสูง", "ภาพถ่ายเบื้องต้น", "ภาพถ่ายเบื้องต้น", "ภาพถ่ายดิจิทัล"]
    rows = [dict(course=dict(subject_name_th=t, subject_name_en=""), sections=[1] if i == 3 else [])
            for i, t in enumerate(titles)]
    body = SimpleNamespace(language="th", message="อยากฝึกถ่ายรูป", history=[])

    def choose(messages, schema):
        data = json.loads(messages[-1]["content"])
        if data["advanced_requested"]:
            assert len(data["courses"]) == 3
            return {"direct": [1]}
        assert [c[1] for c in data["courses"]] == titles[3:]
        return {"direct": [2]}

    monkeypatch.setattr(chat_llm, "structured", choose)
    args = (rows, ["ภาพถ่าย"], body, "ถ่ายภาพ", "llm-api")
    assert select_relevant(*args, disambiguate=True) == rows[3:]
    assert select_relevant(*args, disambiguate=True, advanced=True) == rows[:1]


def test_beginner_followup_rewrites_unverified_prerequisites(chat_client, monkeypatch):
    import chat_llm

    course = chat_client.app.state.catalog.courses[0]
    course.update(subject_name_th="พื้นฐานการถ่ายภาพ", subject_desc_th="การใช้กล้องและจัดแสง")
    prompts = []

    def respond(messages, schema=None, *, brief=False):
        if schema and "state" in schema["properties"]:
            return json.dumps({"intent": "explain", "beginner": True, "state": {}})
        assert brief
        prompts.append(messages[0]["content"])
        if len(prompts) == 1:
            return "พื้นฐานการถ่ายภาพ ไม่ต้องมีพื้นฐานมาก่อนครับ"
        return "ลองพื้นฐานการถ่ายภาพครับ จะได้ฝึกใช้กล้องและจัดแสง"

    monkeypatch.setattr(chat_llm, "provider", lambda: "llm-api")
    monkeypatch.setattr(chat_llm, "complete", respond)
    data = ask(chat_client, "มีตัวไหนเหมาะกับมือใหม่บ้าง", state={"interest": "ถ่ายภาพ"},
               history=[{"role": "user", "content": "อยากเรียนถ่ายภาพ"}]).json()
    assert data["answer_engine"] == "llm-api" and len(prompts) == 2
    assert "จัดแสง" in data["message"] and "ไม่ต้องมีพื้นฐาน" not in data["message"]


@pytest.mark.parametrize("empty", [False, True])
def test_combined_advice_validates_filters_and_selects_before_publication(chat_client, monkeypatch, empty):
    import chat_llm

    monkeypatch.setattr(chat_llm, "provider", lambda: "llm-api")
    courses = chat_client.app.state.catalog.courses
    courses[0].update(subject_name_th="การถ่ายภาพรังสี")
    courses[1].update(subject_name_th="วิชาอาหาร", subject_desc_th="ฝึกถ่ายภาพ")
    courses[2].update(subject_name_th="พื้นฐานการถ่ายภาพ", subject_desc_th="การจัดแสง")
    history = [{"role": "user", "content": "อยากฝึกถ่ายรูป"}]
    calls = []

    def combined(messages, schema):
        assert "replan" in schema["properties"]
        data = json.loads(messages[-1]["content"])
        calls.append(data)
        assert data["history"] == [["user", history[0]["content"]]]
        assert data["proposed_filters"]["interest"] == "ถ่ายภาพ"
        if empty:
            assert data["courses"] == [] and data["other_days"] == ["Wed"]
            return {"direct": [], "message": "ยังไม่พบวิชาที่ตรงครับ ลองดูวันพุธแทนไหมครับ"}
        assert data["courses"] == [[1, "พื้นฐานการถ่ายภาพ", "การจัดแสง"]]
        return {"direct": [1], "message": "ลองพื้นฐานการถ่ายภาพครับ ได้ฝึกจัดแสงด้วย"}

    monkeypatch.setattr(chat_llm, "structured", combined)
    response = chat_client.post("/chat?stream=true", json={
        "message": "วันศุกร์" if empty else "งั้นขอวันพุธ มีตัวไหนเหมาะกับมือใหม่บ้าง",
        "dataset_version": "test-v1", "history": history, "state": {"interest": "ถ่ายภาพ"},
    })
    final = response.json()
    assert len(calls) == 1 and final["total_results"] == int(not empty)
    assert final["understanding_engine"] == final["answer_engine"] == "llm-api"
    assert final["relevance_engine"] == ("no-candidates" if empty else "llm-api")
    assert final["state"]["days"] == (["Fri"] if empty else ["Wed"])
    assert "combined" in final["timing_ms"] and not final.get("answer_pending")


@pytest.mark.parametrize("output", [{"replan": True}, {"direct": [999], "message": "invalid"}])
def test_rejected_draft_replans_once_and_never_streams_invalid_advice(chat_client, monkeypatch, output):
    import chat_llm

    monkeypatch.setattr(chat_llm, "provider", lambda: "llm-api")
    chat_client.app.state.catalog.courses[0]["subject_name_th"] = "พื้นฐานการเงิน"
    stages = []

    def model(messages, schema):
        if "replan" in schema["properties"]:
            stages.append("draft")
            return output
        if "state" in schema["properties"]:
            stages.append("plan")
            return {"state": {}, "intent": "clarify"}
        stages.append("reply")
        return {"message": "อยากเน้นด้านไหนครับ"}

    monkeypatch.setattr(chat_llm, "structured", model)
    data = chat_client.post("/chat?stream=true&idle=true", json={
        "message": "สนใจการเงิน", "dataset_version": "test-v1",
    }).json()
    assert stages == ["draft", "plan", "reply"]
    assert data["results"] == [] and "invalid" not in data["message"]
    assert "draft" in data["timing_ms"]


def test_combined_timeout_does_not_start_more_provider_calls(chat_client, monkeypatch):
    import chat_llm

    monkeypatch.setattr(chat_llm, "provider", lambda: "llm-api")
    chat_client.app.state.catalog.courses[0]["subject_name_th"] = "พื้นฐานการเงิน"
    chat_client.app.state.catalog.courses[1]["subject_desc_th"] = "การเงิน"
    calls = []

    def offline(messages, schema):
        calls.append(schema["title"])
        raise TimeoutError

    monkeypatch.setattr(chat_llm, "structured", offline)
    data = chat_client.post("/chat?stream=true", json={
        "message": "สนใจการเงิน", "dataset_version": "test-v1",
    }).json()
    assert calls == ["Advice"]
    assert data["llm_failure"] == {"stage": "combined", "reason": "timeout"}
    assert data["answer_engine"] == "local-template"
    assert [r["course"]["subject_name_th"] for r in data["results"]] == ["พื้นฐานการเงิน"]


def test_empty_combined_search_never_claims_offerings_on_the_requested_day(chat_client, monkeypatch):
    import chat_llm

    monkeypatch.setattr(chat_llm, "provider", lambda: "llm-api")
    chat_client.app.state.catalog.courses[2]["subject_name_th"] = "พื้นฐานการถ่ายภาพ"

    def model(messages, schema):
        if "replan" in schema["properties"]:
            assert "ZERO courses" in messages[0]["content"]
            return {"direct": [], "message": "มีวิชาถ่ายภาพในวันอังคารให้พิจารณาครับ"}
        if "state" in schema["properties"]:
            return {"state": {}}
        return {"message": "มีวิชาถ่ายภาพในวันอังคารให้พิจารณาครับ", "course_codes": []}

    monkeypatch.setattr(chat_llm, "structured", model)
    result = chat_client.post("/chat?stream=true", json={
        "message": "ถ้าเปลี่ยนเป็นวันอังคารแทนล่ะ", "dataset_version": "test-v1",
        "state": {"interest": "ถ่ายภาพ", "days": ["Thu"]},
        "history": [{"role": "user", "content": "ขอถ่ายภาพวันพฤหัสบดี"}],
    }).json()
    assert not result["results"] and result["state"]["days"] == ["Tue"]
    assert "ยังไม่เจอ" in result["message"] and "วันพุธ" in result["message"]
    assert result["answer_engine"] == "local-template"


@pytest.mark.parametrize("invalid", [
    "ลองเรียน PSY 201 หรือ PSY 345 ดูครับ", "try CS-310", "ลองดูวิชาเศรษฐศาสตร์เบื้องต้น",
    "ลอง “พฤติกรรมผู้บริโภค” ครับ", "ลองเรียน 01234567-61", "PSY２０１", "ลองวิชา 01234567",
])
def test_unretrieved_references_are_rejected_even_without_citations(invalid):
    from chat_grounding import validate_mentions

    with pytest.raises(ValueError):
        validate_mentions(invalid, [])
    with pytest.raises(ValueError):
        validate_mentions("เริ่มจากการเงินครับ " + invalid, [
            {"course": {"subject_name_th": "การเงิน", "subject_code": "01111111-61"}}
        ])


def test_hosted_plan_repairs_first_turn_and_filters_optional_hints(monkeypatch):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")
    replies = iter([{"intent": "oops"}, {"state": {"interest": "อาหาร", "days": "Wed"},
                                        "related_terms": [None, "a", "การทำอาหาร"]}])
    monkeypatch.setattr(chat.chat_llm, "structured", lambda *args: next(replies))
    plan, engine = chat.parse("เรียนอาหารวันพุธ", ChatState(), route=True)
    assert engine == "llm-api"
    assert plan.state.interest == "อาหาร" and plan.state.days == ["Wed"]
    assert plan.related_terms == ["การทำอาหาร"]


def test_stream_choice_uses_context_and_visible_id_only(monkeypatch):
    import chat

    monkeypatch.setattr(chat.chat_llm, "provider", lambda: "llm-api")
    body = chat.ChatRequest(message="เอาที่ได้ฝึกวาด", dataset_version="v",
                            history=[{"role": "user", "content": "สนใจศิลปะ"}])
    rows = [{"course": {"subject_name_th": "ศิลปะ", "subject_code": "01111111-61",
                        "subject_desc_th": "ฝึกวาดเส้น"}, "sections": []}]
    responses = iter([{"choice": 25}, {"choice": 1, "reason": "ได้ฝึกวาดเส้นครับ"}])

    def model(messages, schema):
        assert "choice" in schema["properties"]
        ctx = json.loads(messages[-1]["content"])
        assert ctx["history"] == [["user", "สนใจศิลปะ"]]
        assert ctx["courses"] == [[1, "ศิลปะ", "ฝึกวาดเส้น"]]
        return next(responses)

    monkeypatch.setattr(chat.chat_llm, "structured", model)
    result = chat.generate_reply(body, {"state": ChatState(interest="ศิลปะ"), "results": rows,
                                        "timing_ms": {}, "message": "safe"}, [], "search", "llm-api")
    assert result["answer_retried"] and result["answer_engine"] == "llm-api"
    assert result["answer_sources"] == ["01111111-61"] and "ศิลปะ" in result["message"]


def test_clarification_must_not_invent_alternatives(chat_client, monkeypatch):
    import chat_llm

    monkeypatch.setattr(chat_llm, "provider", lambda: "llm-api")
    replies = iter([{"intent": "clarify", "state": {}}, {"message": "เรียน PSY 201 ดูไหมครับ"}])
    monkeypatch.setattr(chat_llm, "structured", lambda *args: next(replies))
    result = ask(chat_client, "ช่วยหาให้หน่อยนะ").json()
    assert result["answer_engine"] == "local-template" and "PSY" not in result["message"]


def test_read_timetable_handoff_ignores_previous_search(chat_client, monkeypatch):
    import chat_llm

    monkeypatch.setenv("CHAT_OLLAMA_MODEL", "test")
    calls = []

    def recognize(messages, schema):
        calls.append(messages)
        assert "view_timetable" in schema["properties"]["intent"]["enum"]
        return {"intent": "view_timetable", "state": {"interest": "ถ่ายภาพ"}}

    monkeypatch.setattr(chat_llm, "structured", recognize)
    response = chat_client.post("/chat?stream=true", json={
        "dataset_version": "test-v1", "state": {"interest": "ถ่ายภาพ"},
        "history": [{"role": "user", "content": "สนใจถ่ายภาพ"}],
        "message": "เช็กให้ทีว่าตอนนี้เราใส่อะไรไว้แล้วมั่ง",
    }).json()
    assert response["view_timetable"] and not response["results"]
    assert response["retrieval"] == "not-run" and len(calls) == 1
    assert response["state"]["interest"] == "ถ่ายภาพ"


def test_class_times_followup_keeps_topic_and_lists_real_days(chat_client):
    japanese_fixture(chat_client)
    data = ask(chat_client, "แล้วมีวันไหนบ้างครับ", state={"interest": "ญี่ปุ่น"}).json()
    assert data["show_course_times"] and data["state"]["interest"] == "ญี่ปุ่น"
    assert "ศุกร์" in data["message"] and "วันไหน" not in data["message"]
    assert data["answer_sources"] == [r["course"]["subject_code"] for r in data["results"]]
