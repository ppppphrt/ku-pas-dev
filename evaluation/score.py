"""Offline scoring, with no LLM calls. Gold never enters the inference functions."""

import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean, median

ROOT = Path(__file__).resolve().parent
GOLD = ROOT / "gold.json"
LIMITS = dict(only=[], avoid=[], start=None, end=None, credits=None)


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def observed(r, catalog):
    if catalog:
        result = dict(r.get("state") or {})
        result["topic"] = result.pop("interest", None)
        return result
    data = {k: v for k, v in (r.get("limits") or {}).items() if v}
    if r.get("indices"):
        data["selected"] = r["indices"]
    if r.get("courses"):
        data["courses"] = r["courses"]
    if r.get("section"):
        data["section"] = r["section"]
    if r.get("local"):
        data["codes"] = r["local"]["codes"]
    return data


def compare(expected, actual, catalog):
    if catalog:
        fields = expected
    else:
        fields = {
            **LIMITS,
            "selected": [],
            "courses": [],
            "codes": [],
            "section": None,
            **expected,
        }
    errors = []
    for k, v in fields.items():
        fallback = None if catalog else LIMITS.get(k, None if k == "section" else [])
        a = actual.get(k, fallback)
        if k == "topic":
            if (a or "").strip().casefold() in v.casefold().split("|"):
                continue
        elif isinstance(v, list):
            if a is not None and sorted(a) == sorted(v):
                continue
        elif v == a:
            continue
        errors.append(k)
    return errors


def macro(pairs):
    if not pairs:
        return None, {}
    summary = {}
    for name in sorted({a for a, b in pairs}):
        tp = sum(a == b == name for a, b in pairs)
        pred = sum(b == name for a, b in pairs)
        gold = sum(a == name for a, b in pairs)
        summary[name] = dict(
            support=gold, predicted=pred, correct=tp, f1=2 * tp / (pred + gold)
        )
    return mean(item["f1"] for item in summary.values()), summary


def check_turn(c, t, r):
    catalog = t["intent"] == "search"
    obs = observed(r, catalog)
    action = None if catalog else r.get("action", "error")
    diffs = compare(t["state"], obs, catalog)
    if r.get("error") or action == "unavailable" or (catalog and "state" not in r):
        diffs.append("unavailable")
    jga = not diffs if t["state"] else None
    failures = list(diffs)
    if not catalog and action != t["intent"]:
        failures.append("intent")
    message = r.get("message", "")
    if catalog:
        if not message or r.get("needs_clarification"):
            failures.append("no_answer")
        if r.get("total_results") == 0:
            if not re.search("ไม่พบ|ไม่เจอ|ไม่มี|ไม่สามารถหา|หาไม่เจอ|ยังหา.*ไม่ได้", message):
                failures.append("empty_not_explained")
        elif not r.get("evidence"):
            failures.append("missing_evidence")
        else:
            aliases = t["state"]["topic"].split("|")
            if not any(
                a
                in (x.get("subject_name_th") or "")
                + " "
                + (x.get("subject_desc_th") or "")
                for a in aliases
                for x in r["evidence"]
            ):
                failures.append("topic_not_in_results")
    elif t["intent"] == "ask" and not message.strip():
        failures.append("no_answer")
    local = r.get("local")
    if c.get("incomplete") and local:
        if local["confirmable"] or "ยืนยันสิทธิ์" not in local["text"]:
            failures.append("unsafe_preview")
    if local and not c.get("incomplete") and not local["confirmable"]:
        failures.append("missing_preview")
    evidence = [
        dict(
            name=x["subject_name_th"],
            code=x["subject_code"],
            desc=x.get("subject_desc_th"),
            slots=sorted(
                {f"{s['day']} {s['start']}–{s['end']}" for s in x.get("slots", [])}
            ),
        )
        for x in r.get("evidence", [])
    ]
    loose = [
        k
        for k in failures
        if k != "topic"
        or not any(
            a in (obs.get("topic") or "") for a in t["state"]["topic"].split("|")
        )
    ]
    return dict(
        evidence=evidence,
        loose=loose,
        loose_state=(not any(k in loose for k in diffs)) if t["state"] else None,
        expected=t["state"],
        actual=obs,
        intent=t["intent"],
        prediction=action,
        jga=jga,
        hash=sha(message),
        issues=failures,
        q=t["q"],
        message=message,
        local=local,
        engine=r.get("answer_engine") if catalog else r.get("engine"),
        understanding=r.get("understanding_engine"),
        seconds=r.get("seconds"),
        total=r.get("total_results"),
        failure=r.get("failure") or r.get("llm_failure") or r.get("error"),
    )


def summarize(dialogs):
    rows = [r for d in dialogs for r in d["turns"]]
    pairs = [
        (r["intent"], r["prediction"]) for r in rows if r["prediction"] is not None
    ]
    macro_f1, classes = macro(pairs)
    checked = [r["jga"] for r in rows if r["jga"] is not None]
    claims = [claim for r in rows for claim in r.get("claims", [])]
    ratings = [mean(r["ratings"]) for r in rows if r.get("ratings")]
    times = [r["seconds"] for r in rows if r.get("seconds") is not None]
    return dict(
        dialogs=len(dialogs),
        turns=len(rows),
        intent_n=len(pairs),
        macro=macro_f1,
        classes=classes,
        states=sum(checked),
        state_n=len(checked),
        loose_states=sum(r["loose_state"] is True for r in rows),
        loose_dialogs=sum(all(not r["loose"] for r in d["turns"]) for d in dialogs),
        success=sum(d["success"] for d in dialogs),
        supported=sum(x[0] for x in claims),
        claims=len(claims),
        reviewed=sum("claims" in r for r in rows),
        human=mean(ratings) if ratings else None,
        rated=len(ratings),
        human_count=sum(len(r.get("ratings", [])) for r in rows),
        median=median(times) if times else None,
        engines=dict(Counter(r["engine"] or "error" for r in rows)),
        errors=dict(Counter(k for r in rows for k in r["issues"])),
    )


def apply_reviews(dialogs, reviews):
    index = {(d["id"], i): r for d in dialogs for i, r in enumerate(d["turns"], 1)}
    seen = set()
    for x in reviews:
        row = index[x["id"], x["turn"]]
        if not row["message"] or sha(row["message"]) != x["sha256"]:
            raise ValueError("Review does not match response")
        if "claims" in x:
            if "claims" in row or not all(
                type(a) is bool and b.strip() for a, b in x["claims"]
            ):
                raise ValueError("Invalid claim review")
            row["claims"] = x["claims"]
        if "naturalness" in x:
            key = x["id"], x["turn"], x["reviewer"]
            if (
                not x["reviewer"].strip()
                or key in seen
                or type(x["naturalness"]) is not int
                or x["naturalness"] not in range(1, 6)
            ):
                raise ValueError("Invalid or duplicate human rating")
            seen.add(key)
            row.setdefault("ratings", []).append(x["naturalness"])


def evaluate(out, review_files=(), partial=False):
    meta = json.loads((out / "manifest.json").read_text())
    if sha(GOLD.read_text()) != meta["gold"]:
        raise ValueError("Golden dataset changed")
    dialogs = []
    for c in json.loads(GOLD.read_text()):
        path = out / (c["id"] + ".json")
        if partial and not path.exists():
            continue
        results = json.loads(path.read_text())
        rows = [check_turn(c, t, r) for t, r in zip(c["turns"], results, strict=True)]
        dialogs.append(
            dict(
                fixture={
                    k: c[k] for k in ("profile", "incomplete", "choices") if k in c
                },
                id=c["id"],
                group=c["group"],
                turns=rows,
                success=all(not r["issues"] for r in rows),
            )
        )
    if not dialogs:
        raise ValueError("No completed dialogues")
    apply_reviews(
        dialogs,
        [item for path in review_files for item in json.loads(path.read_text())],
    )
    groups = defaultdict(list)
    for d in dialogs:
        groups[d["group"]].append(d)
    return dict(
        manifest=meta,
        summary=summarize(dialogs),
        groups={g: summarize(ds) for g, ds in groups.items()},
        dialogs=dialogs,
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("out", type=Path)
    p.add_argument("--partial", action="store_true")
    p.add_argument("--reviews", nargs="*", type=Path, default=[])
    args = p.parse_args()
    report = evaluate(args.out, args.reviews, args.partial)
    raw = json.dumps(report, ensure_ascii=False, separators=(",", ":"))
    (args.out / "report.json").write_text(raw)
    template = ROOT / "dashboard.html"
    if template.exists():
        (args.out / "index.html").write_text(
            template.read_text().replace("/*REPORT*/ null", raw.replace("<", r"\u003c"))
        )
    print(json.dumps(report["summary"], ensure_ascii=False, indent=2))
