import json

from fastapi.testclient import TestClient

from main import create_app
from semantic_index import course_text, index_key


def test_index_uses_searchable_catalog_text(client):
    catalog = client.app.state.catalog
    original = index_key(catalog)
    course = catalog.courses[0]
    course.update(
        subject_name_th="การเขียนโปรแกรม",
        subject_desc_en="\tControl flow and functions.\nPrerequisite: Intro to Computing",
        faculty="วิทยาศาสตร์",
    )
    assert "Control flow and functions." in course_text(course)
    assert "วิทยาศาสตร์" in course_text(course)
    assert "Prerequisite" not in course_text(course)
    assert index_key(catalog) != original
    course.update(subject_desc_th="", subject_desc_en="")
    assert course["subject_code"] in course_text(course)


def test_pgvector_opt_in_exposes_search_separately_from_chat(client, monkeypatch, tmp_path):
    import main

    version = client.app.state.catalog.metadata["dataset_version"]

    class TestIndex:
        def __init__(self, dsn, catalog):
            assert dsn == "test-index"
            assert catalog.metadata["dataset_version"] == version
            self.calls = []

        def rank(self, query, indices, threshold):
            self.calls.append((query, indices, threshold))
            return [(indices[0], 0.9)] if indices else []

    monkeypatch.setenv("KU_SEMANTIC_INDEX_DSN", "test-index")
    monkeypatch.delenv("KU_SEMANTIC_CHAT_ENABLED", raising=False)
    monkeypatch.setattr(main, "PostgresSemantic", TestIndex)
    catalog = client.app.state.catalog
    catalog_path = tmp_path / "semantic-catalog.json"
    catalog_path.write_text(json.dumps({"metadata": catalog.metadata, "courses": catalog.courses}))
    with TestClient(create_app(catalog_path, semantic=False, demo=True)) as search_client:
        metadata = search_client.get("/metadata").json()
        assert metadata["semantic_ready"] is True
        response = search_client.post("/search", json={"query": "learn about software", "days": ["Mon"]})
        assert response.status_code == 200
        result, = response.json()["results"]
        assert result["subject_code"] == "002-61"
        assert result["similarity_score"] == 0.9
        assert search_client.get("/keyword-search", params={"q": "Programming"}).json()["total_results"] == 2
        response = search_client.post("/chat?quick=true", json={
            "dataset_version": version,
            "message": "ค้นหา Programming",
        })
        assert response.json()["retrieval"] == "keyword"
        assert len(search_client.app.state.catalog.semantic_index.calls) == 1
