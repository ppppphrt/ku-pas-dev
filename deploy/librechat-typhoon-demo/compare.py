"""Compare the same public questions against KU-PAS and the local Typhoon endpoint."""

import argparse
import json
import os
import time
from pathlib import Path
from secrets import token_urlsafe
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from uuid import uuid4

QUESTIONS = [
    ("greeting", "สวัสดี"),
    ("interest", "อยากกล้าพูดนำเสนอต่อหน้าคนเยอะ ๆ ควรเรียนวิชาไหน"),
    ("ge-negation", "อยากหาวิชาศึกษาทั่วไปที่ไม่ใช่ภาษาอังกฤษ วันไหนก็ได้ พอจะมีไหม"),
    ("course-fact", "01005101-67 เป็น GE ไหม แล้วมีวิชาบังคับก่อนอะไร"),
    ("graduation", "ตอนนี้เราขาดวิชาอะไรอีกบ้าง ถึงจะยื่นจบได้"),
    ("ge-progress", "ตอนนี้ gened ของเราครบตามหลักสูตรแล้วหรือยัง"),
]

KUPAS = "https://ku-pas-dev.vercel.app/api"
LIBRECHAT = "http://localhost:3180"
ENDPOINT = "Typhoon Local"
SYSTEM = (
    "คุณคือผู้ช่วยวางแผนการเรียนที่ตอบเป็นภาษาไทย "
    "ใช้ข้อมูลอ้างอิงที่ได้รับประกอบคำตอบ ถ้าขาดข้อมูลให้บอกตรง ๆ หรือถามเพื่อขอรายละเอียด "
    "ห้ามแต่งชื่อหรือรหัสวิชา วิชาที่นักศึกษายังขาด หรือสิทธิ์ลงทะเบียน"
)


def http_request(url, body=None, timeout=80, api_key=None, accept="application/json"):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    headers = {"Content-Type": "application/json", "Accept": accept}
    if api_key:
        headers["Authorization"] = "Bearer " + api_key
    if url.startswith(LIBRECHAT + "/"):
        headers.update({
            "Origin": LIBRECHAT,
            "Referer": LIBRECHAT + "/",
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 KU-PAS-Local-Test/1.0",
        })
    return urlopen(Request(url, data=data, headers=headers), timeout=timeout)


def request(url, body=None, timeout=80, api_key=None):
    with http_request(url, body, timeout, api_key) as response:
        return json.load(response)


def librechat_token():
    path = Path(__file__).with_name("runtime") / "demo-account.json"
    if not path.exists():
        account = {"email": "kupas-demo@example.test", "password": token_urlsafe(28)}
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
            json.dump(account, out)
    else:
        account = json.loads(path.read_text())
    try:
        return request(LIBRECHAT + "/api/auth/login", account)["token"]
    except HTTPError as error:
        if error.code not in (400, 401, 404):
            raise
    request(LIBRECHAT + "/api/auth/register", {
        **account, "name": "KU-PAS demo", "username": "kupas-demo", "confirm_password": account["password"],
    })
    return request(LIBRECHAT + "/api/auth/login", account)["token"]


def librechat_answer(question, token):
    body = {
        "text": question,
        "messageId": str(uuid4()),
        "conversationId": None,
        "parentMessageId": "00000000-0000-0000-0000-000000000000",
        "endpoint": ENDPOINT,
        "endpointType": "custom",
        "model": "typhoon-local",
        "promptPrefix": SYSTEM,
        "temperature": 0,
        "maxOutputTokens": 450,
    }
    path = "/api/agents/chat/" + quote(ENDPOINT, safe="")
    with http_request(
        LIBRECHAT + path, body, timeout=100, api_key=token, accept="text/event-stream",
    ) as response:
        if response.headers.get_content_type() != "application/json":
            return answer_from_stream(response)
        started = json.load(response)
    stream_id = quote(started["streamId"], safe="")
    query = urlencode({"generationCreatedAt": started["generationCreatedAt"]}) if "generationCreatedAt" in started else ""
    path = f"/api/agents/chat/stream/{stream_id}"
    if query:
        path += "?" + query
    with http_request(LIBRECHAT + path, timeout=100, api_key=token, accept="text/event-stream") as response:
        return answer_from_stream(response)


def answer_from_stream(response):
    event_type = "message"
    for line in response:
        if line.startswith(b"event: "):
            event_type = line[7:].decode().strip()
            continue
        if not line.startswith(b"data: {"):
            continue
        event = json.loads(line[6:])
        if event_type == "error" or event.get("error"):
            raise ValueError(event.get("message") or str(event.get("error") or "LibreChat returned a chat error"))
        if not event.get("final"):
            continue
        message = event.get("responseMessage", {})
        if message.get("error"):
            raise ValueError(message.get("text") or "LibreChat returned a chat error")
        answer = message.get("text") or "\n".join(
            part["text"] for part in message.get("content", [])
            if part.get("type") == "text" and isinstance(part.get("text"), str)
        )
        if answer.strip():
            return answer
    raise ValueError("LibreChat did not return a completed answer")


def compare(target):
    metadata = request(KUPAS + "/metadata") if target == "kupas" else {}
    config = dict(
        line.split("=", 1)
        for line in Path(__file__).with_name(".env.demo").read_text().splitlines()
    ) if target == "typhoon" else {}
    token = librechat_token() if target == "librechat" else None
    for name, question in QUESTIONS:
        started = time.monotonic()
        try:
            if target == "kupas":
                reply = request(KUPAS + "/chat", {
                    "message": question, "dataset_version": metadata["dataset_version"],
                })
                row = {
                    "answer": reply["message"],
                    "courses": [
                        {
                            "code": item["course"]["subject_code"],
                            "name": item["course"]["subject_name_th"],
                            "ge": item["classification"]["status"],
                        }
                        for item in reply["results"]
                    ],
                    "retrieval": reply["retrieval"],
                    "degree_plan_required": reply.get("degree_plan_required", False),
                }
            elif target == "librechat":
                row = {"answer": librechat_answer(question, token)}
            else:
                reply = request("http://127.0.0.1:8189/v1/chat/completions", {
                    "model": "typhoon-local", "temperature": 0, "max_tokens": 450,
                    "messages": [
                        {"role": "system", "content": SYSTEM},
                        {"role": "user", "content": question},
                    ],
                }, api_key=config["LOCAL_TYPHOON_KEY"])
                row = {"answer": reply["choices"][0]["message"]["content"]}
        except (OSError, ValueError, KeyError, IndexError) as error:
            row = {"error": str(error)}
        yield {
            "id": name, "question": question,
            "seconds": round(time.monotonic() - started, 2), **row,
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=["kupas", "librechat", "typhoon"])
    args = parser.parse_args()
    path = Path(__file__).with_name(args.target + "-answers.jsonl")
    with path.open("w", encoding="utf-8") as output:
        for record in compare(args.target):
            output.write(json.dumps(record, ensure_ascii=False) + "\n")
            output.flush()
            print(record["id"], record["seconds"], "error" if "error" in record else "ok", flush=True)
