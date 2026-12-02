import base64
import hashlib
from urllib.parse import parse_qs, urlsplit

import ku_student

PERIOD = {"academic_year": 2569, "semester": 1}
STUDENT = "6600000001"
HOST = "https://testserver"


def configure(client, monkeypatch):
    settings = {
        "KU_ALL_LOGIN_AUTHORIZE_URL": "https://provider.example/authorize",
        "KU_ALL_LOGIN_TOKEN_URL": "https://provider.example/token",
        "KU_ALL_LOGIN_PROFILE_URL": "https://provider.example/profile",
        "KU_ALL_LOGIN_REDIRECT_URI": f"{HOST}/ku-student/callback",
        "KU_ALL_LOGIN_CLIENT_ID": "kupas-test",
        "KU_ALL_LOGIN_CLIENT_SECRET": "fake-test-client-secret",
        "KU_ALL_LOGIN_STUDENT_FIELD": "username",
        "KU_STUDENT_SESSION_SECRET": "synthetic-test-secret-never-use-in-production",
    }
    for key, value in settings.items():
        monkeypatch.setenv(key, value)
    login = client.app.state.ku_student = ku_student.KUStudentLogin()
    client.app.state.enrollments.username = "test-service-account"
    client.app.state.enrollments.password = "test-service-password"
    return login


def state_from(response):
    return parse_qs(urlsplit(response.headers["location"]).query)["state"][0]


def test_sso_bound_student_report_and_logout(client, monkeypatch):
    configure(client, monkeypatch)
    first = client.get(f"{HOST}/ku-student/login", follow_redirects=False)
    assert first.status_code == 303
    assert first.headers["location"].startswith("https://provider.example/authorize?")
    assert "HttpOnly" in first.headers["set-cookie"] and "Secure" in first.headers["set-cookie"]
    assert first.headers["cache-control"] == "no-store"

    calls = []
    auth_query = parse_qs(urlsplit(first.headers["location"]).query)

    def provider(request):
        calls.append(request.full_url)
        if request.full_url.endswith("/token"):
            form = parse_qs(request.data.decode())
            assert form["code"] == ["synthetic-code"]
            verifier = form["code_verifier"][0].encode()
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier).digest()).decode().rstrip("=")
            assert auth_query["code_challenge"] == [challenge]
            assert auth_query["code_challenge_method"] == ["S256"]
            assert form["redirect_uri"] == [f"{HOST}/ku-student/callback"]
            return {"access_token": "synthetic-token"}
        assert request.get_header("Authorization") == "Bearer synthetic-token"
        return {"username": "b" + STUDENT}

    monkeypatch.setattr(ku_student, "provider_json", provider)
    assert client.post(f"{HOST}/degree-plan/student-report", json=PERIOD).status_code == 401
    bad = client.get(f"{HOST}/ku-student/callback?code=synthetic-code&state=bad", follow_redirects=False)
    assert bad.headers["location"].endswith("student-login=failed")
    assert not calls
    start = client.get(f"{HOST}/ku-student/login", follow_redirects=False)
    auth_query = parse_qs(urlsplit(start.headers["location"]).query)
    callback = client.get(
        f"{HOST}/ku-student/callback?code=synthetic-code&state={state_from(start)}",
        follow_redirects=False,
    )
    assert callback.headers["location"] == "/degree-plan"
    assert "synthetic-token" not in ",".join(callback.headers.values())
    assert client.get(f"{HOST}/ku-student/session").json()["authenticated"] is True
    assert client.post(f"{HOST}/degree-plan/student-report", json={**PERIOD, "student_code": "6600000002"}).status_code == 422

    import degree_plan

    def data(service, student, term):
        assert student == STUDENT
        assert term.model_dump() == PERIOD
        return degree_plan.demo_inputs(term)

    monkeypatch.setattr(degree_plan, "load_inputs", data)
    result = client.post(f"{HOST}/degree-plan/student-report", json=PERIOD)
    assert result.status_code == 200
    assert result.json()["sample"] is False
    assert result.headers["cache-control"] == "no-store"
    assert STUDENT not in result.text
    assert client.post(f"{HOST}/ku-student/logout", headers={"Origin": "https://other.example"}).status_code == 403
    assert client.post(f"{HOST}/ku-student/logout", headers={"Origin": HOST}).status_code == 204
    assert client.post(f"{HOST}/degree-plan/student-report", json=PERIOD).status_code == 401


def test_nonstudent_or_forged_session_denied(client, monkeypatch):
    configure(client, monkeypatch)
    monkeypatch.setattr(ku_student, "provider_json", lambda req: {"access_token": "test", "username": "personnel"})
    start = client.get(f"{HOST}/ku-student/login", follow_redirects=False)
    result = client.get(
        f"{HOST}/ku-student/callback?code=synthetic-code&state={state_from(start)}",
        follow_redirects=False,
    )
    assert result.headers["location"].endswith("student-login=failed")
    client.cookies.set(ku_student.STUDENT_COOKIE, "student-code-is-not-a-session")
    assert client.post(f"{HOST}/degree-plan/student-report", json=PERIOD).status_code == 401
