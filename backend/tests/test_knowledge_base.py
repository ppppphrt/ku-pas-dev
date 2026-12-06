import pytest

import chat_llm
from knowledge_base import find_article


@pytest.mark.parametrize(
    ("question", "language", "expected", "source"),
    [
        ("วิชาบังคับก่อน คืออะไร มันคือวิชา GE มั้ย", "th", "ต้องผ่านก่อน", "#page=5"),
        ("ติด F แล้วลงเรียนสองวิชาพร้อมกันได้ไหม", "th", "อาจารย์ประจำวิชา", "#page=5"),
        ("เทอมปกติลงได้สูงสุดกี่หน่วยกิต", "th", "22 หน่วยกิต", "#page=4"),
        ("ขอดูเงื่อนไขการลงทะเบียนหน่อยมีอะไรบ้าง", "th", "สิทธิ์ลงทะเบียน", "/regis"),
        ("What is GE?", "en", "General Education", "/ge-nisit"),
        ("กราฟแผนหลักสูตรอ่านยังไง", "th", "SKE", "/degree-plan"),
    ],
)
def test_chat_answers_from_public_knowledge(client, monkeypatch, question, language, expected, source):
    monkeypatch.setattr(chat_llm, "provider", lambda: pytest.fail("Knowledge answer must not call the LLM"))
    response = client.post("/chat?quick=true", json={
        "message": question,
        "language": language,
        "dataset_version": "test-v1",
        "state": {"interest": "อังกฤษ", "days": ["Wed"]},
    })
    response.raise_for_status()
    data = response.json()
    assert data["engine"] == "knowledge-base"
    assert expected in data["message"]
    assert source in data["knowledge_sources"][0]["url"]
    assert data["results"] == []
    assert data["state"]["interest"] == "อังกฤษ"
    assert data["state"]["days"] == ["Wed"]


@pytest.mark.parametrize("query", [
    "อยากหาวิชาศึกษาทั่วไปที่ไม่ใช่ภาษาอังกฤษ วันไหนก็ได้",
    "วิชาบังคับก่อนของ 01219114 คืออะไร",
    "เงื่อนไขลงทะเบียนเรียนวิชา Programming",
    "ถ้าถอน Programming 1 กระทบวิชาไหน",
])
def test_course_questions_keep_existing_route(query):
    assert find_article(query) is None


def test_list_public_articles_in_english(client):
    response = client.get("/knowledge?language=en")
    response.raise_for_status()
    articles = response.json()
    assert len(articles) == 6
    assert {article["id"] for article in articles} >= {"prerequisite", "credit-limit"}
    assert all(article["title"] and article["answer"] and article["sources"] for article in articles)
