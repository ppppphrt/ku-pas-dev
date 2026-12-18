import json

import pytest

import chat_llm
from chat import ChatState, ChatTurn, parse
from chat_planner import PlannerTurn, interpret


@pytest.fixture
def hosted(monkeypatch):
    monkeypatch.setenv("LLM_API_KEY", "dummy")
    monkeypatch.setenv("LLM_MODEL", "dummy")
    monkeypatch.setenv("LLM_BASE_URL", "https://api.opentyphoon.ai/v1")


def test_planner_context_is_typed_bounded_and_never_returns_a_write(client, hosted, monkeypatch):
    seen = []

    def mock(messages, schema):
        seen.append(json.loads(messages[-1]["content"]))
        return {"action": "select", "indices": [2], "limits": {"start": "12:00"}}

    monkeypatch.setattr(chat_llm, "structured", mock)
    body = {"stage": "list", "message": "เอาตัวที่เรียนหลังเที่ยงแทน",
            "limits": {"avoid": ["Fri"]}, "selected": [1],
            "choices": [{"number": 1, "days": ["Tue"]}, {"number": 2, "days": ["Mon"]}]}
    r = client.post("/chat/planner", json=body)
    assert r.headers["cache-control"] == "no-store"
    data = r.json()
    assert data["engine"] == "typhoon" and data["indices"] == [2]
    assert data["limits"]["avoid"] == ["Fri"] and data["limits"]["start"] == "12:00"
    assert seen[0]["selected"] == [1]
    assert client.post("/chat/planner", json={**body, "grades": ["A"]}).status_code == 422
    for msg in ["ขอดูเกรด", "รหัสนิสิต 0000000000", "password"]:
        assert client.post("/chat/planner", json={"message": msg}).json()["engine"] == "private"
    assert len(seen) == 1


@pytest.mark.parametrize("raw", [
    {"action": "confirm"}, {"action": "select", "indices": [5]},
    {"action": "lookup", "courses": ["99999999"]},
    {"action": "adjust", "limits": {"start": "25:00"}},
    {"action": "suggest", "limits": {"only": ["Wed"], "avoid": ["Wed"]}},
    {"action": "lookup", "courses": ["01234567"], "section": "100"},
])
def test_rejects_invalid_or_invented_actions(hosted, monkeypatch, raw):
    monkeypatch.setattr(chat_llm, "structured", lambda *args: raw)
    answer = interpret(PlannerTurn(message="01234567"))
    assert answer["action"] == "unavailable"


def test_followup_repairs_invalid_topic_without_losing_filters(hosted, monkeypatch):
    answers = iter([{"intent": "bad"}, {"intent": "explain", "state": {}, "beginner": True}])
    monkeypatch.setattr(chat_llm, "structured", lambda *args: next(answers))
    prior = ChatState(interest="ดำน้ำ", days=["Thu"])
    result, engine = parse("เริ่มจากศูนย์เอาตัวไหนดี", prior, [ChatTurn(role="user", content="ดำน้ำ")])
    assert result.state == prior and result.beginner and engine == "llm-api"


def test_relative_replacement_preserves_others_and_earlier_limits():
    from chat_planner import validate_decision
    turn = PlannerTurn(message="เปลี่ยนตัวท้ายเป็นตัวเรียนศุกร์", stage="list",
                       selected=[2, 5], limits={"avoid": ["Mon"]},
                       choices=[{"number": i} for i in range(1, 6)])
    result = validate_decision({"action": "replace", "replace": 5, "indices": [4],
                                "limits": {"only": ["Fri"], "avoid": []}}, turn)
    assert result["action"] == "select" and result["indices"] == [2, 4]
    assert result["limits"]["only"] == [] and result["limits"]["avoid"] == ["Mon"]
    with pytest.raises(ValueError):
        validate_decision({"action": "replace", "replace": 3, "indices": [4]}, turn)


def test_timetable_inquiry_is_distinct_from_public_search():
    from chat_planner import validate_decision
    raw = {"action": "suggest", "message": "ช่วยบอกแผนหน่อยได้ไหมครับ?"}
    assert validate_decision(raw, PlannerTurn(message="ศิลปะ")) == {"action": "other"}
    assert not validate_decision(raw, PlannerTurn(message="เลือกให้", stage="asking"))["message"]
    with pytest.raises(ValueError):
        validate_decision(raw, PlannerTurn(message="เว้นวันเสาร์", stage="asking"))


def test_subset_is_not_a_weekly_constraint():
    from chat_planner import model_context, validate_decision
    turn = PlannerTurn(message="ตัดตัวที่เรียนวันเสาร์ออก", stage="list",
                       selected=[3, 1], limits={"avoid": ["Fri"]},
                       choices=[{"number": 1, "days": ["Sat", "Wed"]},
                                {"number": 2, "days": ["Wed"]}, {"number": 3, "days": ["Mon"]}])
    assert json.loads(model_context(turn))["options_by_day"]["Wed"] == [1, 2]
    for action, indices in [("remove", [1]), ("select", [3])]:
        result = validate_decision({"action": action, "indices": indices,
                                    "limits": {"avoid": ["Sat"], "only": ["Mon"]}}, turn)
        assert result["action"] == "select" and result["indices"] == [3]
        assert result["limits"] == turn.limits.model_dump()
    for invalid in ([], [2], [1, 3]):
        with pytest.raises(ValueError):
            validate_decision({"action": "remove", "indices": invalid}, turn)
    result = validate_decision({"action": "adjust", "limits": {"avoid": ["Fri", "Sat"]}}, turn)
    assert result["limits"]["avoid"] == ["Fri", "Sat"]


def test_opening_acknowledges_before_asking():
    from chat_planner import validate_decision
    turn = PlannerTurn(message="จัดตารางให้หน่อย", stage="opening")
    for prefix in ("", "ได้ครับ "):
        result = validate_decision({"action": "ask", "message": prefix + "สนใจวิชาไหนครับ?"}, turn)
        assert result["message"] == "ได้ครับ สนใจวิชาไหนครับ?"


def test_view_saved_table_is_a_read_even_during_selection(hosted, monkeypatch):
    monkeypatch.setattr(chat_llm, "structured", lambda *a: {
        "action": "view_timetable", "message": "เพิ่มแล้ว", "indices": [2],
    })
    turn = PlannerTurn(stage="list", message="สรุปของที่มีอยู่ที")
    assert interpret(turn) == {"action": "view_timetable", "engine": "typhoon"}


@pytest.mark.parametrize(("recent", "model", "expected"), [
    (["curriculum", "timetable"], "continue", "timetable"),
    (["timetable", "curriculum"], "continue", "curriculum"),
    (["timetable", "search"], "continue", "clarify"),
    ([], "curriculum", "clarify"),
    (["timetable", "timetable", "curriculum"], "timetable", "curriculum"),
    (["curriculum", "curriculum", "timetable"], "curriculum", "timetable"),
])
def test_plan_scope_context(client, hosted, monkeypatch, recent, model, expected):
    def classify(messages, schema):
        assert messages[-1] == {"role": "user", "content": "ขอดูแผนเรียนหน่อย"}
        if recent and recent[-1] in ("timetable", "curriculum"):
            assert len(messages) == 3 and messages[1]["role"] == "assistant"
            assert ("รายสัปดาห์" if recent[-1] == "timetable" else "หลักสูตร") in messages[1]["content"]
        else:
            assert len(messages) == 2
        assert "continue" in schema["properties"]["action"]["enum"]
        return {"action": model}

    monkeypatch.setattr(chat_llm, "structured", classify)
    result = client.post("/chat/plan-scope", json={"message": "ขอดูแผนเรียนหน่อย", "recent": recent})
    assert result.headers["cache-control"] == "no-store"
    assert result.json()["action"] == expected and result.json()["engine"] == "typhoon"


def test_scope_safe_transitions(client, hosted, monkeypatch):
    def post(message, **extra):
        return client.post("/chat/plan-scope", json={"message": message, **extra})

    monkeypatch.setattr(chat_llm, "structured", lambda *_: pytest.fail("private"))
    assert post("แผนเรียนของฉันได้ F").json()["engine"] == "private"
    assert post("แผนเรียน", recent=["private student info"]).status_code == 422
    assert post("แผนเรียน", history=["transcript"]).status_code == 422
    monkeypatch.setattr(chat_llm, "structured", lambda *_: {"action": "curriculum"})
    assert post("เปลี่ยนเป็นแผนเรียนตามหลักสูตร", recent=["timetable"]).json()["action"] == "curriculum"
    monkeypatch.setattr(chat_llm, "structured", lambda *_: {"action": "clarify"})
    assert post("ไม่แน่ใจว่าแผนเรียนแบบไหน", recent=["timetable"]).json()["action"] == "clarify"
    monkeypatch.setattr(chat_llm, "structured", lambda *_: {"action": "remove"})
    assert post("ดูแผนเรียนที่ลงไว้").json()["action"] == "clarify"

    def unavailable(*_):
        raise TimeoutError()

    monkeypatch.setattr(chat_llm, "structured", unavailable)
    result = post("อยากดูแผนเรียน").json()
    assert result["action"] == "clarify" and result["failure"]["reason"] == "timeout"


def test_explanation_frame_is_bounded_and_read_only(client, hosted, monkeypatch):
    body = {"message": "คนอื่นจะเห็นด้วยไหม", "recent": ["timetable"],
            "sources": ["kuedu", "browser"], "focus": "origin"}

    def classify(messages, schema):
        assert "KU-EDU" in messages[1]["content"]
        assert "เบราว์เซอร์" in messages[1]["content"]
        assert "ที่มาของข้อมูล" in messages[1]["content"]
        assert messages[2]["content"] == body["message"]
        return {"action": "access"}

    monkeypatch.setattr(chat_llm, "structured", classify)
    path = "/chat/plan-scope"
    assert client.post(path, json=body).json()["action"] == "access"
    for update in ({"sources": ["raw record"]}, {"focus": "delete"}, {"items": ["private"]}):
        assert client.post(path, json={**body, **update}).status_code == 422
    monkeypatch.setattr(chat_llm, "structured", lambda *_: pytest.fail("private"))
    assert client.post(path, json={**body, "message": "GPA 3.12"}).json()["engine"] == "private"


def test_search_continuation_preserves_filters_after_an_explanation(client, hosted, monkeypatch):
    def classify(messages, schema):
        assert "กรองผลเดิม" in messages[0]["content"]
        assert "แค็ตตาล็อก" in messages[1]["content"]
        return {"action": "continue"}

    monkeypatch.setattr(chat_llm, "structured", classify)
    body = {"message": "ขอช่วงบ่ายเท่านั้น", "recent": ["search"],
            "sources": ["catalog"], "focus": "reliability"}
    result = client.post("/chat/plan-scope", json=body).json()
    assert result["action"] == "other"


@pytest.mark.parametrize(("message", "extracted", "expected"), [
    ("ที่บอกคือเอาวิชาลงในตาราง", "การเขียนโปรแกรม", None),
    ("ช่วยเอา ฟิสิกส์ทั่วไป I หมู่ 3 ไปใส่ให้ที", "ฟิสิกส์ทั่วไป I หมู่ 3", "ฟิสิกส์ทั่วไป I หมู่ 3"),
    ("หมายถึงให้ใส่ในตาราง", None, None),
])
def test_add_request_only_carries_a_verbatim_title(client, hosted, monkeypatch, message, extracted, expected):
    monkeypatch.setattr(chat_llm, "structured", lambda *_: {"action": "add_request", "course": extracted})
    result = client.post("/chat/plan-scope", json={
        "message": message, "recent": ["timetable"], "sources": ["browser"], "focus": "enrollment",
    }).json()
    assert result["action"] == "add_request"
    assert result.get("course") == expected
    assert "plan" not in result
