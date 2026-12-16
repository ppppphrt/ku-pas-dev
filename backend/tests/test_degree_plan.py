import hashlib
import json
from datetime import UTC, datetime, timedelta

import enrollments
from degree_plan import demo_inputs
from enrollments import EnrollmentService, SemesterRequest

KEY = "synthetic-degree-access-code-00000000001"
LEGACY = "synthetic-enrollment-access-code-000001"
STUDENT = "6500000001"
PERIOD = {"academic_year": 2568, "semester": 2}
PRE, TARGET, CO, PASSED = "01001241-64", "01005101-67", "01001251-64", "01001317-67"


def test_report_limits_student_scope_and_applies_rules(client, monkeypatch):
    expires = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    grants = {
        hashlib.sha256(KEY.encode()).hexdigest(): {
            "student_code": STUDENT, "expires_at": expires, "degree_plan": True,
        },
        hashlib.sha256(LEGACY.encode()).hexdigest(): {
            "student_code": STUDENT, "expires_at": expires,
        },
    }
    monkeypatch.setenv("KUEDU_USERNAME", "synthetic")
    monkeypatch.setenv("KUEDU_PASSWORD", "synthetic")
    monkeypatch.setenv("KUEDU_STUDENT_ACCESS", json.dumps(grants))
    client.app.state.enrollments = EnrollmentService()
    _, _, grades, groups, subjects, rules, _ = demo_inputs(SemesterRequest(**PERIOD))
    client.app.state.catalog.by_code.update({
        row.subject_code: {"credits": 3, "sections": []} for row in subjects
    })
    client.app.state.catalog.by_code[TARGET]["sections"] = [
        {"section_id": campus, "campus": campus, "schedule_complete": True, "time_slots": [{"day": "Wed"}]}
        for campus in ("บางเขน", "กำแพงแสน", None)
    ]
    status = {"student_code": STUDENT, "plan_id": 777, "entrance_year": 2565, "major_name_th": "Synthetic major", "campus_name_th": "วิทยาเขตบางเขน"}
    grade_rows = [row.model_dump() for row in grades] + [
        {"subject_code": PASSED, "grade": "B", "academic_year": 68, "semester": 1},
        {"subject_code": PRE, "grade": "A", **PERIOD},
    ]
    registration = {
        "subject_code": CO, "subject_name": "Companion",
        "enroll_status": "A", "instrs": [], "schedules": ["Th 9:00-11:00"],
    }
    responses = {
        "/std/status": ({"student_code": STUDENT}, status),
        "/std/grades": ({"student_code": STUDENT}, grade_rows),
        "/cur/structure": ({"plan_id": 777}, [row.model_dump() for row in groups]),
        "/cur/plan/subjects": ({"plan_id": 777}, [row.model_dump() for row in subjects]),
        "/cur/preco/subjects": ({"plan_id": 777}, [row.model_dump() for row in rules]),
        "/std/enrollment/semester": ({"student_code": STUDENT, **PERIOD}, [registration, registration]),
    }
    calls = []

    def post(path, body, token=None):
        calls.append(path)
        if path == "/token/pair":
            return {"access": "synthetic-token"}
        expected, payload = responses[path]
        assert body == expected
        assert token == "synthetic-token"
        return payload

    monkeypatch.setattr(enrollments, "post_json", post)

    def fetch(key, body=PERIOD):
        return client.post("/degree-plan/report", json=body, headers={"X-Enrollment-Key": key})

    for key in ("", "wrong", LEGACY):
        denied = fetch(key)
        assert denied.status_code == 403
        assert denied.headers["cache-control"] == "no-store"
    assert fetch(KEY, {**PERIOD, "student_code": "6500000002"}).status_code == 422
    assert not calls

    def pilot(student, key=KEY, consent=True):
        return client.post("/degree-plan/pilot", json={
            **PERIOD, "student_code": student, "consent": consent,
        }, headers={"X-Enrollment-Key": key})

    assert client.get("/metadata").json()["grade_access_enabled"]
    assert pilot("6500000002").status_code == 403
    assert pilot(STUDENT, LEGACY).status_code == 403
    assert pilot(STUDENT, consent=False).status_code == 422
    assert not calls
    response = pilot(STUDENT)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert STUDENT not in response.text
    calls.clear()
    assert fetch(KEY).json() == response.json()
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert STUDENT not in response.text and "synthetic-token" not in response.text
    report = response.json()
    assert report["class_year"] == 4
    assert report["completed_bases"] == [PASSED.split("-")[0]]
    assert report["earned"] == 3 and report["remaining"] == 9
    assert len(report["enrolled"]) == 1
    assert report["enrolled"][0]["schedules"] == ["Th 9:00-11:00"]
    by_code = {row["code"]: row for row in report["courses"]}
    assert by_code[PRE]["grade"] == "F"
    assert by_code[PASSED]["grade"] == "B"
    assert by_code[PASSED]["grade_period"] == {"academic_year": 2568, "semester": 1}
    assert by_code[TARGET]["plan_periods"] == [{"class_year": 2, "semester": 1}]
    assert by_code[TARGET]["requirements"][0]["status"] == "approval"
    assert [row["campus"] for row in by_code[TARGET]["sections"]] == ["บางเขน"]
    assert by_code[CO]["state"] == "in_progress"
    assert by_code[CO]["requirements"][0]["status"] == "concurrent"

    assert not report["prerequisites_unavailable"]

    for status_code in (500, 504, 429, 403):
        def unavailable(path, body, token=None, status_code=status_code):
            if path == "/cur/preco/subjects":
                raise enrollments.UpstreamError(status_code)
            return post(path, body, token)

        monkeypatch.setattr(enrollments, "post_json", unavailable)
        result = pilot(STUDENT)
        if status_code == 403:
            assert result.status_code == 502
            continue
        assert result.status_code == 200
        partial = result.json()
        assert partial["prerequisites_unavailable"] and partial["requirements_incomplete"]
        assert all(not c["requirements"] for c in partial["courses"])
        for field in ("sample", "completed_bases", "enrolled", "groups", "remaining", "earned"):
            assert partial[field] == report[field]
        assert {c["code"]: c["grade"] for c in partial["courses"]} == {
            c["code"]: c["grade"] for c in report["courses"]
        }
    monkeypatch.setattr(enrollments, "post_json", post)
    assert not pilot(STUDENT).json()["requirements_incomplete"]
    grade_rows[0]["grade"] = "W"
    after_withdrawal = {row["code"]: row for row in fetch(KEY).json()["courses"]}
    assert after_withdrawal[TARGET]["requirements"][0]["status"] == "blocked"
    assert after_withdrawal[CO]["requirements"][0]["status"] == "concurrent"

    variant = PRE.rsplit("-", 1)[0] + "-67"
    responses["/cur/plan/subjects"][1].append(dict(subjects[0].model_dump(), subject_code=variant))
    client.app.state.catalog.by_code[variant] = {"credits": 3, "sections": []}
    grade_rows[0] = dict(grade_rows[0], subject_code=PRE.split("-")[0], grade="A")
    ambiguous = fetch(KEY).json()
    assert ambiguous["earned"] == 3
    assert PRE.split("-")[0] in ambiguous["review_codes"]
    by_code = {row["code"]: row for row in ambiguous["courses"]}
    assert by_code[PRE]["state"] == by_code[variant]["state"] == "pending"
    assert by_code[TARGET]["requirements"][0]["status"] == "review"

    def denied(path, body, token=None):
        if path == "/cur/structure":
            raise enrollments.UpstreamError(403)
        return post(path, body, token)

    monkeypatch.setattr(enrollments, "post_json", denied)
    error = fetch(KEY)
    assert error.status_code == 502
    assert error.json()["error"]["message"] == "KU-EDU request failed at /cur/structure (status 403)."
    assert STUDENT not in error.text
    monkeypatch.setattr(enrollments, "post_json", post)
    status["student_code"] = "6500000002"
    assert fetch(KEY).status_code == 502


def test_demo_needs_no_private_grant(client):
    response = client.post("/degree-plan/demo", json=PERIOD)
    assert response.status_code == 200
    assert response.json()["sample"] is True
    assert response.headers["cache-control"] == "no-store"


def test_ske_demo_follows_both_curriculum_plans_without_catalog_credits(client):
    totals = {
        "coop": [21, 19, 19, 19, 18, 19, 9, 16],
        "exchange": [21, 19, 19, 22, 21, 19, 10, 9],
    }
    for track, expected in totals.items():
        response = client.post(f"/degree-plan/demo?track={track}", json=PERIOD)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        report = response.json()
        assert report["sample"] and report["sample_source"]["year"] == 2565
        assert report["sample_source"]["track"] == track
        assert report["enrolled"] == []
        assert sum(group["required"] for group in report["groups"]) == 140
        assert (report["earned"], report["remaining"]) == (14, 126)
        course_by_code = {row["code"]: row for row in report["courses"]}
        assert course_by_code["01219114"]["grade"] == "F"
        assert course_by_code["01219118"]["credits"] == 4
        lab = course_by_code["01219117"]
        assert {rule["code"]: rule["type"] for rule in lab["requirements"]} == {
            "01219114": "pre", "01219115": "pre", "01219116": "co",
        }
        assert course_by_code["01219335"]["requirements"][0]["alternative"] == "01204113"
        named = [
            {**period, "credits": row["credits"]}
            for row in report["courses"] for period in row["plan_periods"]
        ]
        entries = named + report["elective_slots"]
        assert [
            sum(row["credits"] for row in entries if (row["class_year"], row["semester"]) == (year, term))
            for year in range(1, 5) for term in (1, 2)
        ] == expected
        assert ("01219490" in course_by_code) == (track == "coop")
        assert ("01219399" in course_by_code) == (track == "exchange")
    assert client.post("/degree-plan/demo?track=invalid", json=PERIOD).status_code == 422


def test_grade_availability_requires_active_scoped_grant(client):
    service = client.app.state.enrollments
    service.username = service.password = "synthetic"
    now = datetime.now(UTC)
    service.grants = {
        "expired": (STUDENT, now - timedelta(days=1), True),
        "enrollment": (STUDENT, now + timedelta(days=1), False),
    }
    metadata = client.get("/metadata").json()
    assert metadata["enrollment_enabled"] and not metadata["grade_access_enabled"]
    assert STUDENT not in json.dumps(metadata)


def test_grade_check_is_scoped_and_never_returns_records(client, monkeypatch):
    expiry = (datetime.now(UTC) + timedelta(hours=2)).isoformat()
    def grant(key, allowed):
        return {hashlib.sha256(key.encode()).hexdigest(): {
            "student_code": STUDENT, "expires_at": expiry, "degree_plan": allowed,
        }}

    monkeypatch.setenv("KUEDU_USERNAME", "synthetic")
    monkeypatch.setenv("KUEDU_PASSWORD", "synthetic")
    monkeypatch.setenv("KUEDU_STUDENT_ACCESS", json.dumps(grant(LEGACY, False)))
    monkeypatch.setenv("KUEDU_GRADE_PILOT", json.dumps({**grant(KEY, True), **grant(LEGACY, True)}))
    service = client.app.state.enrollments = EnrollmentService()
    assert service.student(LEGACY) == STUDENT
    assert service.grade_access_enabled
    calls = []
    results = []
    def post(path, body, token=None):
        calls.append(path)
        if path == "/token/pair":
            return {"access": "synthetic-token"}
        assert path == "/std/grades" and body == {"student_code": STUDENT}
        assert token == "synthetic-token"
        return results

    monkeypatch.setattr(enrollments, "post_json", post)
    def check(key=KEY, student=STUDENT, consent=True):
        return client.post("/degree-plan/grade-check", json={"student_code": student, "consent": consent},
                           headers={"X-Enrollment-Key": key})

    assert check(LEGACY).status_code == 403
    assert check("").status_code == 403
    assert check(student="6500000002").status_code == 403
    assert check(consent=False).status_code == 422
    assert not calls
    assert check().json() == {"source": "KU-EDU", "has_records": False, "has_results": False}
    results.append({"subject_code": PASSED, "grade": "B+", **PERIOD})
    response = check()
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"source": "KU-EDU", "has_records": True, "has_results": True}
    results.append({"bad": "private"})
    assert check().json()["error"]["message"] == "grades:unexpected_response"

    def deny(*args):
        raise enrollments.UpstreamError(403)
    monkeypatch.setattr(enrollments, "post_json", deny)
    assert check().json()["error"]["message"] == "grades:forbidden"
    service.access = None
    assert check().json()["error"]["message"] == "service_login:forbidden"
