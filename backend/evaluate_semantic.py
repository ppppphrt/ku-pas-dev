"""Compare catalog keyword search and SBERT with reviewed course relevance labels."""

import argparse
import json
from pathlib import Path
from statistics import mean
from time import perf_counter

from build_semantic_index import ROOT, active_catalog, prepare_embeddings
from schemas import Filters
from semantic_index import clean_text, index_key
from semantic_model import SbertEncoder


def metrics(codes, relevant, k):
    matches = [code in relevant for code in codes[:k]]
    hits = sum(matches)
    return {
        f"precision@{k}": hits / k,
        f"recall@{k}": hits / len(relevant),
        "mrr": next((1 / rank for rank, code in enumerate(codes, 1) if code in relevant), 0),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("labels", type=Path)
    parser.add_argument("--catalog", type=Path, help="Use a local catalog fixture")
    parser.add_argument("--campus", default="บางเขน")
    parser.add_argument("--k", type=int, default=5, choices=range(1, 101), metavar="1–100")
    parser.add_argument("--pool", action="store_true", help="Print candidate descriptions for relevance review")
    args = parser.parse_args()

    labels = json.loads(args.labels.read_text(encoding="utf-8"))
    catalog = active_catalog(args.catalog)
    encoder = SbertEncoder()
    key = index_key(catalog)
    embeddings = prepare_embeddings(catalog, encoder, ROOT / ".local" / "semantic" / f"{key}.npy")
    by_cohort = {}
    output = []
    for case in labels:
        query = case["query"]
        indices = [
            index for index in catalog.filtered(Filters.model_validate(case.get("filters", {})))
            if not args.campus or catalog.courses[index]["campus"] == args.campus
        ]
        allowed = {catalog.courses[index]["subject_code"] for index in indices}
        relevant = set(case.get("relevant", []))
        if not args.pool and (not relevant or relevant - allowed):
            parser.error(f"{case['id']}: expected valid relevant codes; outside scope: {sorted(relevant - allowed)}")
        keyword_start = perf_counter()
        keyword = [catalog.courses[index]["subject_code"] for index, _ in catalog.keyword(query, indices)]
        keyword_ms = (perf_counter() - keyword_start) * 1000
        semantic_start = perf_counter()
        vector = encoder.encode([clean_text(query)])[0]
        scores = embeddings[indices] @ vector
        ranked = sorted(
            ((float(score), catalog.courses[index]["subject_code"]) for index, score in zip(indices, scores, strict=True)
             if score >= 0.2),
            key=lambda row: (-row[0], row[1]),
        )
        semantic = [code for _, code in ranked]
        semantic_ms = (perf_counter() - semantic_start) * 1000
        if args.pool:
            codes = list(dict.fromkeys(keyword[:args.k] + semantic[:args.k] + sorted(relevant)))
            candidates = []
            for code in codes:
                course = catalog.by_code[code]
                candidates.append({
                    "code": code,
                    "title": course["subject_name_en"] or course["subject_name_th"],
                    "description": (course["subject_desc_en"] or course["subject_desc_th"])[:300],
                })
            output.append({"id": case["id"], "query": query, "candidates": candidates})
            continue
        row = {"id": case["id"], "query": query, "cohort": case["cohort"]}
        by_cohort.setdefault(case["cohort"], []).append(row)
        for method, result, duration in (("keyword", keyword, keyword_ms), ("sbert", semantic, semantic_ms)):
            row[method] = {
                **metrics(result, relevant, args.k),
                "top": result[:args.k],
                "elapsed_ms": round(duration, 1),
            }
        output.append(row)

    if args.pool:
        print(json.dumps(output, ensure_ascii=False, indent=2))
        return
    summary = {}
    for name, rows in by_cohort.items():
        summary[name] = {
            method: {metric: round(mean(row[method][metric] for row in rows), 4)
                     for metric in (f"precision@{args.k}", f"recall@{args.k}", "mrr")}
            for method in ("keyword", "sbert")
        }
    print(json.dumps({
        "dataset_version": catalog.metadata["dataset_version"],
        "index_key": key,
        "campus": args.campus,
        "metrics": summary,
        "queries": output,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
