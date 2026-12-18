"""Bounded LLM transport. Credentials and endpoint configuration stay server-side."""

import json
import logging
import os
import tomllib
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path
from threading import BoundedSemaphore
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

CONFIG_PATH = Path(__file__).with_name("chat.local.toml")
log = logging.getLogger(__name__)
TURN_BUDGET_SECONDS = 48
REQUEST_TIMEOUT_SECONDS = 30
_turn_deadline = ContextVar("llm_turn_deadline", default=None)


@contextmanager
def turn_budget(deadline=None):
    """Each request gets an isolated budget shared by both LLM stages and retries."""
    outer = _turn_deadline.get()
    deadline = deadline if deadline is not None else monotonic() + TURN_BUDGET_SECONDS
    token = _turn_deadline.set(min(outer, deadline) if outer is not None else deadline)
    try:
        yield
    finally:
        _turn_deadline.reset(token)


def time_left():
    deadline = _turn_deadline.get()
    return deadline - monotonic() if deadline is not None else TURN_BUDGET_SECONDS


def compact_schema(value):
    if isinstance(value, dict):
        return {
            key: compact_schema(item)
            for key, item in value.items()
            if key not in {"title", "description", "default"}
        }
    if isinstance(value, list):
        return [compact_schema(item) for item in value]
    return value


def transient(error):
    if isinstance(error, HTTPError):
        return error.code in {408, 429, 500, 502, 503, 504}
    return isinstance(error, (TimeoutError, URLError, ConnectionError))


def request_json(request, deadline, *, timeout_limit=REQUEST_TIMEOUT_SECONDS, retry=True):
    """Retry once for transient failures, only within the original stage/turn budget."""
    for attempt in range(2):
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise TimeoutError("LLM time budget exhausted")
        try:
            with urlopen(request, timeout=min(timeout_limit, remaining)) as response:
                raw = response.read(256_001)
            if monotonic() >= deadline:
                raise TimeoutError("LLM time budget exhausted")
            return json.loads(raw)
        except (OSError, ValueError) as error:
            if not retry or attempt or not transient(error):
                if isinstance(error, HTTPError):
                    error.close()
                raise
            delay = 0.25
            if isinstance(error, HTTPError):
                try:
                    delay = max(delay, float(error.headers.get("Retry-After", "0")))
                except ValueError:
                    # A date-form/unknown Retry-After must not cause an immediate retry.
                    delay = 3
                except (AttributeError, TypeError):
                    pass
                finally:
                    error.close()
            # Do not retry earlier than Retry-After, or spend the last seconds on a retry.
            if delay > 2 or deadline - monotonic() < delay + 3:
                raise
            sleep(delay)


def failure_details(error, stage):
    """Return only bounded categories; never log provider bodies, prompts or credentials."""
    details = {"stage": stage, "reason": "invalid_response"}
    if isinstance(error, HTTPError):
        details.update(reason="provider_http_error", http_status=error.code)
    elif isinstance(error, TimeoutError) or (
        isinstance(error, URLError) and isinstance(error.reason, TimeoutError)
    ):
        details["reason"] = "timeout"
    elif isinstance(error, OSError):
        details["reason"] = "connection_error"
    elif isinstance(error, json.JSONDecodeError):
        details["reason"] = "invalid_json"
    log.warning(
        "LLM fallback stage=%s reason=%s http_status=%s",
        stage,
        details["reason"],
        details.get("http_status"),
    )
    return details


def settings():
    try:
        with CONFIG_PATH.open("rb") as source:
            local = tomllib.load(source)
    except (OSError, ValueError):
        local = {}
    return {
        name: os.getenv(env) or (local.get(name) if isinstance(local.get(name), str) else "")
        for name, env in {
            "api_key": "LLM_API_KEY",
            "model": "LLM_MODEL",
            "base_url": "LLM_BASE_URL",
        }.items()
    }


def provider():
    config = settings()
    if config["api_key"] and config["model"]:
        return "llm-api"
    if os.getenv("CHAT_OLLAMA_MODEL"):
        return "ollama"
    return None


TYPHOON_PRIMARY = "typhoon-v2.5-30b-a3b-instruct"
TYPHOON_SECONDARY = "typhoon-v2.1-12b-instruct"
HEDGE_DELAY = 4.0
# Avoid unbounded work if a provider is slow. In-flight urllib calls cannot be
# cancelled, so their permits remain held until they finish or time out.
_pool = ThreadPoolExecutor(max_workers=16, thread_name_prefix="typhoon")
_permits = BoundedSemaphore(16)
_calls = ContextVar("typhoon_calls", default=None)


@contextmanager
def track_models(calls=None):
    events = [] if calls is None else calls
    token = _calls.set(events)
    try:
        yield events
    finally:
        _calls.reset(token)


def submit_bounded(request, deadline):
    if not _permits.acquire(blocking=False):
        return None
    try:
        future = _pool.submit(request_json, request, deadline, retry=False)
    except BaseException:
        _permits.release()
        raise
    future.add_done_callback(lambda _: _permits.release())
    return future


def typhoon_result(request, payload, deadline, schema):
    # Never change endpoints, API keys or a user's custom model selection.
    event = {"secondary": False, "used": None}
    if _calls.get() is not None:
        _calls.get().append(event)
    delay = min(HEDGE_DELAY, max(1.5, (deadline - monotonic()) / 2))
    primary = submit_bounded(request, deadline)
    if primary is None:
        result = request_json(request, deadline)
        event["used"] = "30B"
        return result
    pending = {primary}
    try:
        if not wait(pending, timeout=max(0, min(delay, deadline - monotonic()))).done:
            if not primary.done() and deadline - monotonic() > 1.25:
                other = Request(
                    request.full_url, headers=dict(request.header_items()),
                    data=json.dumps(dict(payload, model=TYPHOON_SECONDARY),
                                    ensure_ascii=False, separators=(",", ":")).encode(),
                )
                second = submit_bounded(other, deadline)
                if second is not None:
                    event["secondary"] = True
                    pending.add(second)
        while pending:
            ready = wait(pending, timeout=max(0, deadline - monotonic()), return_when=FIRST_COMPLETED).done
            if not ready:
                raise TimeoutError("Typhoon stage deadline")
            for future in sorted(ready, key=lambda item: item is not primary):
                pending.remove(future)
                try:
                    result = future.result()
                    choice = result["choices"][0]
                    content = choice["message"]["content"]
                    if not isinstance(content, str) or not content.strip() or choice.get("finish_reason") == "length":
                        raise ValueError("Incomplete response")
                    if schema:
                        obj = decode_object(content)
                        if not isinstance(obj, dict) or not set(schema.get("required", ())) <= obj.keys():
                            raise ValueError("Missing response fields")
                except (OSError, ValueError, KeyError, IndexError, TypeError) as error:
                    if future is not primary:
                        event["secondary_error"] = getattr(error, "code", None) or type(error).__name__
                    if pending:
                        continue
                    raise
                event["used"] = "30B" if future is primary else "12B"
                return result
    finally:
        for future in pending:
            future.cancel()


def complete(messages, schema=None, *, brief=False):
    engine = provider()
    if engine is None:
        raise ValueError("No LLM configured")
    headers = {"Content-Type": "application/json"}
    planning = "state" in (schema or {}).get("properties", {})
    max_tokens = 160 if brief else 512 if planning else 450
    routing = "action" in (schema or {}).get("properties", {})
    temperature = 0.0 if routing else 0.2 if planning else 0.5
    if "choice" in (schema or {}).get("properties", {}):
        temperature, max_tokens = 0.1, 112
    if routing:
        max_tokens = 220
    if "direct" in (schema or {}).get("properties", {}):
        temperature = 0.0
        max_tokens = 180 if "replan" in schema["properties"] else 64
    # A card introduction has no planning stage. Allow more time while users read
    # their results, without extending the 48-second turn budget.
    timeout_limit = 42 if brief else REQUEST_TIMEOUT_SECONDS
    deadline = min(
        _turn_deadline.get() or monotonic() + TURN_BUDGET_SECONDS,
        monotonic() + timeout_limit,
    )
    if engine == "ollama":
        endpoint = "http://127.0.0.1:11434/api/chat"
        payload = {
            "model": os.environ["CHAT_OLLAMA_MODEL"],
            "messages": messages,
            "stream": False,
            "options": {"temperature": temperature, "num_predict": max_tokens},
        }
        if schema:
            payload["format"] = schema
    else:
        config = settings()
        base = (config["base_url"] or "https://api.opentyphoon.ai/v1").rstrip("/")
        url = urlsplit(base)
        if url.scheme != "https" or not url.hostname or url.username or url.password:
            raise ValueError("LLM_BASE_URL must be an HTTPS API base URL")
        endpoint = base + "/chat/completions"
        headers["Authorization"] = "Bearer " + config["api_key"]
        payload = {
            "model": config["model"],
            "messages": messages,
            "stream": False,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
    request = Request(endpoint, data=json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode(), headers=headers)
    if (engine == "llm-api" and endpoint == "https://api.opentyphoon.ai/v1/chat/completions"
            and payload["model"] == TYPHOON_PRIMARY and os.environ.get("TYPHOON_HEDGE", "1") == "1"):
        result = typhoon_result(request, payload, deadline, schema)
    else:
        result = request_json(request, deadline, timeout_limit=timeout_limit)
    if engine == "ollama":
        content = result["message"]["content"]
    else:
        choice = result["choices"][0]
        if not isinstance(choice, dict):
            raise ValueError("Invalid provider choice")
        if brief and choice.get("finish_reason") == "length":
            raise ValueError("Incomplete course introduction")
        content = choice["message"]["content"]
    if not isinstance(content, str) or not content.strip() or len(content) > 12000:
        raise ValueError("Empty or oversized model reply")
    return content.strip()


def structured(messages, schema):
    return decode_object(complete(messages, schema))


def decode_object(content):
    content = content.strip()
    if content.startswith("```"):
        content = content.split("\n", 1)[1].rsplit("```", 1)[0]
    return json.loads(content)


def conversation(history):
    # The request contract is larger for UI compatibility; model context is bounded.
    return [{"role": turn.role, "content": turn.content[:1000]} for turn in history[-6:]]
