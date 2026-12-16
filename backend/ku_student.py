"""KU ALL-Login adapter for same-origin student sessions."""

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
from datetime import UTC, datetime, timedelta
from urllib.parse import quote_plus, urlencode, urlsplit
from urllib.request import Request, build_opener

import jwt
from fastapi import HTTPException, Response
from fastapi import Request as HttpRequest
from fastapi.responses import RedirectResponse

from enrollments import NoRedirects

LOGIN_COOKIE = "__Host-kupas-ku-login"
STUDENT_COOKIE = "__Host-kupas-ku-student"
SESSION_SECONDS = 3600
LOGIN_SECONDS = 600
STUDENT_CODE = re.compile(r"[0-9]{10}")
NONTRI = re.compile(r"[bg]([0-9]{10})", re.IGNORECASE)


def endpoint(value):
    url = urlsplit(value)
    if url.scheme != "https" or not url.hostname or url.username or url.password or url.fragment or url.query:
        raise ValueError("Expected a fixed HTTPS URL")
    return value


class KUStudentLogin:
    def __init__(self):
        self.enabled = False
        try:
            self.authorize_url = endpoint(os.environ["KU_ALL_LOGIN_AUTHORIZE_URL"])
            self.token_url = endpoint(os.environ["KU_ALL_LOGIN_TOKEN_URL"])
            self.profile_url = endpoint(os.environ["KU_ALL_LOGIN_PROFILE_URL"])
            self.redirect_uri = endpoint(os.environ["KU_ALL_LOGIN_REDIRECT_URI"])
            self.client_id = os.environ["KU_ALL_LOGIN_CLIENT_ID"]
            self.client_secret = os.environ["KU_ALL_LOGIN_CLIENT_SECRET"]
            self.profile_field = os.environ["KU_ALL_LOGIN_STUDENT_FIELD"]
            self.profile_format = os.getenv("KU_ALL_LOGIN_STUDENT_FORMAT", "nontri")
            self.scope = os.getenv("KU_ALL_LOGIN_SCOPE", "").strip()
            self.basic = os.getenv("KU_ALL_LOGIN_TOKEN_AUTH", "post")
            self.secret = os.environ["KU_STUDENT_SESSION_SECRET"]
            self.origin = "{0.scheme}://{0.netloc}".format(urlsplit(self.redirect_uri))
            self.enabled = bool(
                self.client_id and self.client_secret and self.profile_field
                and len(self.secret.encode()) >= 32 and self.profile_format in ("nontri", "student_code")
                and self.basic in ("basic", "post")
                and urlsplit(self.redirect_uri).path in ("/api/ku-student/callback", "/ku-student/callback")
            )
        except (KeyError, ValueError):
            pass

    def encode(self, claims, kind, lifetime):
        now = datetime.now(UTC)
        return jwt.encode(
            {**claims, "aud": kind, "iss": self.origin, "iat": now, "exp": now + timedelta(seconds=lifetime)},
            self.secret,
            algorithm="HS256",
        )

    def decode(self, token, kind):
        try:
            return jwt.decode(
                token or "",
                self.secret,
                algorithms=["HS256"],
                audience=kind,
                issuer=self.origin,
                options={"require": ["exp", "iat", "iss", "aud"]},
            )
        except jwt.InvalidTokenError:
            return None

    def student(self, request):
        if not self.enabled:
            return None
        session = self.decode(request.cookies.get(STUDENT_COOKIE), "student")
        if not session or not STUDENT_CODE.fullmatch(session.get("sub", "")):
            return None
        return session

    def authorize(self, chat=False):
        state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        query = dict(
            response_type="code", client_id=self.client_id, redirect_uri=self.redirect_uri,
            code_challenge=challenge, code_challenge_method="S256", state=state,
        )
        if self.scope:
            query["scope"] = self.scope
        response = RedirectResponse(f"{self.authorize_url}?{urlencode(query)}", 303)
        clear_cookie(response, STUDENT_COOKIE)
        set_cookie(response, LOGIN_COOKIE, self.encode({"state": state, "verifier": verifier, "chat": chat}, "student-login", LOGIN_SECONDS), LOGIN_SECONDS)
        return response

    def exchange(self, code, verifier):
        form = dict(
            grant_type="authorization_code", code=code, redirect_uri=self.redirect_uri,
            code_verifier=verifier,
        )
        headers = {"Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded"}
        if self.basic == "basic":
            encoded = base64.b64encode(f"{quote_plus(self.client_id)}:{quote_plus(self.client_secret)}".encode()).decode()
            headers["Authorization"] = f"Basic {encoded}"
        else:
            form.update(client_id=self.client_id, client_secret=self.client_secret)
        token = provider_json(Request(self.token_url, urlencode(form).encode(), headers))["access_token"]
        if not isinstance(token, str) or not re.fullmatch(r"[\x21-\x7e]{1,8192}", token):
            raise ValueError("Invalid access token")
        profile = provider_json(Request(self.profile_url, headers={
            "Accept": "application/json", "Authorization": f"Bearer {token}",
        }))
        identity = profile[self.profile_field]
        if not isinstance(identity, str):
            raise ValueError("Invalid student identity")
        if self.profile_format == "nontri":
            match = NONTRI.fullmatch(identity)
            if match:
                return match.group(1)
        elif STUDENT_CODE.fullmatch(identity):
            return identity
        raise ValueError("Profile is not a student account")


def provider_json(request):
    with build_opener(NoRedirects).open(request, timeout=10) as response:
        size = 65536
        raw = response.read(size + 1)
        if len(raw) > size:
            raise ValueError("Provider response too large")
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError("Invalid provider response")
        return data


def set_cookie(response, key, value, age):
    response.set_cookie(key, value, max_age=age, secure=True, httponly=True, samesite="lax", path="/")


def clear_cookie(response, key):
    response.delete_cookie(key, secure=True, httponly=True, samesite="lax", path="/")


def available(app):
    return app.state.ku_student.enabled and app.state.enrollments.has_service_account


def install_routes(app):
    @app.get("/ku-student/session", tags=["KU student"])
    def session(request: HttpRequest):
        login = app.state.ku_student
        authenticated = login.student(request) if available(app) else None
        return {"authenticated": bool(authenticated), "expires_at": authenticated["exp"] if authenticated else None}

    @app.get("/ku-student/login", tags=["KU student"])
    def sign_in(chat: bool = False):
        if not available(app):
            raise HTTPException(503, "University student sign-in is not configured.")
        return app.state.ku_student.authorize(chat)

    @app.get("/ku-student/callback", tags=["KU student"])
    def callback(request: HttpRequest):
        if not available(app):
            raise HTTPException(503, "University student sign-in is not configured.")
        login = app.state.ku_student
        transaction = login.decode(request.cookies.get(LOGIN_COOKIE), "student-login")
        code, state = request.query_params.get("code", ""), request.query_params.get("state", "")
        response = RedirectResponse("/degree-plan?student-login=failed", 303)
        response.headers["Referrer-Policy"] = "no-referrer"
        clear_cookie(response, LOGIN_COOKIE)
        if (
            not transaction or len(state) > 128 or not state.isascii()
            or not hmac.compare_digest(transaction["state"], state)
            or not re.fullmatch(r"[\x21-\x7e]{1,4096}", code)
        ):
            return response
        try:
            student = login.exchange(code, transaction["verifier"])
        except (KeyError, TypeError, ValueError, OSError):
            return response
        response.headers["Location"] = "/login" if transaction.get("chat") else "/degree-plan"
        set_cookie(response, STUDENT_COOKIE, login.encode({"sub": student}, "student", SESSION_SECONDS), SESSION_SECONDS)
        return response

    @app.post("/ku-student/logout", tags=["KU student"])
    def sign_out(request: HttpRequest):
        login = app.state.ku_student
        if login.enabled and request.headers.get("origin") != login.origin:
            raise HTTPException(403, "University sign-out requires the same site.")
        response = Response(status_code=204)
        clear_cookie(response, LOGIN_COOKIE)
        clear_cookie(response, STUDENT_COOKIE)
        return response
