"""Run bounded read-only probes. Never include gold labels, grades or receipts."""

import argparse
import hashlib
import json
import subprocess
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
GOLD = ROOT / "gold.json"
HOST = "https://ku-pas-dev.vercel.app/api/"
lock = threading.Lock()
stop = threading.Event()
last = 0.0


def call(route, body=None):
    global last
    with lock:
        time.sleep(max(0, last + 0.8 - time.monotonic()))
        last = time.monotonic()
    args = [
        "curl",
        "-sS",
        "--max-time",
        "65",
        "--write-out",
        "\n%{http_code}",
        HOST + route,
    ]
    if body is not None:
        args += ["-H", "Content-Type: application/json", "--data-binary", "@-"]
    resp = subprocess.run(
        args, input=json.dumps(body).encode(), capture_output=True, timeout=69
    )
    if resp.returncode:
        return {"error": "timeout" if resp.returncode == 28 else "network"}
    raw, code = resp.stdout.rsplit(b"\n", 1)
    if code != b"200":
        if code in (b"401", b"403", b"409", b"429"):
            stop.set()
        return {"error": "http_" + code.decode()}
    return json.loads(raw)


def catalog_turn(q, session, version):
    body = dict(
        conversation_id=session["cid"],
        message=q,
        language="th",
        state=session["state"],
        history=session["history"][-12:],
        dataset_version=version,
    )
    r = call("chat", body)
    if r.get("state") is not None:
        session["state"] = r["state"]
    if r.get("message"):
        session["history"] += [
            dict(role="user", content=q),
            dict(role="assistant", content=r["message"][:900]),
        ]
    evidence = []
    for row in r.get("results", []):
        c = row["course"]
        brief = {
            k: c.get(k)
            for k in [
                "subject_code",
                "subject_name_th",
                "subject_name_en",
                "credits",
                "subject_desc_th",
            ]
        }
        brief["slots"] = [
            slot
            for s in row.get("sections", [])
            for slot in s.get("section", s).get("time_slots", [])
        ]
        evidence.append(brief)
    out = {
        k: r[k]
        for k in [
            "message",
            "answer_engine",
            "understanding_engine",
            "answer_sources",
            "state",
            "needs_clarification",
            "total_results",
            "error",
            "llm_failure",
            "understanding_failure",
        ]
        if k in r
    }
    return dict(out, evidence=evidence)


def planner_turn(q, session, fixtures):
    inp = dict(
        stage=session["stage"], message=q, limits=session["limits"], language="th"
    )
    if session["stage"] == "list":
        inp.update(choices=session["choices"], selected=session["selected"])
    r = call("chat/planner", inp)
    act = r.get("action")
    session["limits"] = r.get("limits") or session["limits"]
    if act == "ask" and session["stage"] == "opening":
        session["stage"] = "asking"
    if act == "lookup":
        session["stage"] = "course"
    if act == "suggest" and fixtures:
        session.update(
            stage="list",
            choices=fixtures["choices"],
            selected=list(range(1, len(fixtures["choices"]) + 1)),
        )
    if act == "select":
        session["selected"] = r.get("indices", [])
    if fixtures and act in ("select", "suggest"):
        key = ",".join(map(str, sorted(session["selected"])))
        r["local"] = fixtures["sets"].get(key)
    return dict(r, context=inp)


def probe(c, version, out, fixtures):
    path = out / (c["id"] + ".json")
    if path.exists() or stop.is_set():
        return
    choices = c.get("choices", [])
    state = dict(
        cid=str(uuid.uuid4()),
        history=[],
        state={},
        choices=choices,
        limits={},
        selected=[x["number"] for x in choices],
        stage="list" if choices else "opening",
    )
    rows = []
    for turn in c["turns"]:
        if stop.is_set():
            return
        t = time.monotonic()
        if c["group"] in ("discover", "refine"):
            row = catalog_turn(turn["q"], state, version)
        else:
            row = planner_turn(turn["q"], state, fixtures.get(c["id"]))
        rows.append(dict(row, seconds=round(time.monotonic() - t, 2)))
        if (row.get("failure") or row.get("llm_failure") or {}).get("http_status") in [
            401,
            403,
            429,
        ]:
            stop.set()
    tmp = path.with_suffix(".part")
    tmp.write_text(json.dumps(rows, ensure_ascii=False))
    tmp.replace(path)
    print(
        c["id"],
        [
            (r.get("engine", r.get("answer_engine", r.get("error"))), r["seconds"])
            for r in rows
        ],
        flush=True,
    )


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--groups", nargs="+")
    parser.add_argument("--workers", type=int, choices=range(1, 5), default=3)
    parser.add_argument("--live", action="store_true", required=True)
    args = parser.parse_args()
    cases = json.loads(GOLD.read_text())
    jobs = [c for c in cases if not args.groups or c["group"] in args.groups]
    if not jobs:
        raise SystemExit("No cases selected")
    fixtures = {}
    if any(c["group"] == "personal" for c in jobs):
        fixtures = json.loads(
            subprocess.check_output(["node", str(ROOT / "fixtures.mjs")], cwd=ROOT)
        )
    version = call("metadata")["dataset_version"]
    args.out.mkdir(parents=True, exist_ok=True)
    meta = args.out / "manifest.json"
    info = dict(
        gold=hashlib.sha256(GOLD.read_bytes()).hexdigest(), host=HOST, dataset=version
    )
    if meta.exists():
        saved = json.loads(meta.read_text())
        if any(saved[k] != v for k, v in info.items()):
            raise SystemExit("Run changed. Choose a new directory.")
    else:
        meta.write_text(
            json.dumps(
                dict(info, started=datetime.now(UTC).isoformat()), indent=2
            )
        )
    jobs.sort(key=lambda c: c["id"].split("-")[-1])
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        list(pool.map(lambda c: probe(c, version, args.out, fixtures), jobs))
    if stop.is_set():
        raise SystemExit(
            "Stopped for rate limit, access or version change. Check results before resuming."
        )


if __name__ == "__main__":
    run()
