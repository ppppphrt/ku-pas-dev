from types import SimpleNamespace

from ge_progress import lookup_ge_courses


def test_ge_progress_resolves_verified_versions_and_flags_ambiguous_matches(client):
    catalog = client.app.state.catalog
    template = {
        **catalog.courses[0],
        "campus": "บางเขน",
        "credits": 3,
    }
    for code in ["01234567-64", "01234567-67", "01234567-68", "01234568-67"]:
        catalog.by_code[code] = {**template, "subject_code": code}
    client.app.state.ge = SimpleNamespace(courses={
        "01234567-64": {"status": "mock", "competencies": [2]},
        "01234567-67": {"status": "verified", "competencies": [1, 4]},
        "01234567-68": {"status": "verified", "competencies": [4, 1]},
        "01234568-67": {"status": "mock", "competencies": [2]},
    }, metadata={})

    codes = ["01234567", "01234567-64", "01234567-67", "01234568-67", "01234569"]
    response = client.post("/ge/courses", json={"codes": codes})
    assert response.status_code == 200
    rows = response.json()["courses"]
    assert [row["status"] for row in rows] == [
        "verified", "unverified", "verified", "unverified", "missing",
    ]
    assert rows[0]["matched_codes"] == ["01234567-67", "01234567-68"]
    assert rows[0]["competencies"] == [1, 4]
    assert rows[1]["competencies"] == rows[3]["competencies"] == []

    catalog.by_code["01234567-68"]["credits"] = 2
    ambiguous, = lookup_ge_courses(catalog, client.app.state.ge, ["01234567"])["courses"]
    assert ambiguous["status"] == "ambiguous"
    assert ambiguous["credits"] is None
