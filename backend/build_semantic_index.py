"""Encode the active course catalog offline and optionally publish it to pgvector."""

import argparse
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

import psycopg

from catalog import Catalog
from db_main import load_db_main
from semantic_index import course_text, index_key, vector_text
from semantic_model import DIMENSION, SbertEncoder

ROOT = Path(__file__).parent


def prepare_embeddings(catalog, encoder, cache, batch_size=16, progress=None):
    import numpy as np

    if cache.exists():
        existing = np.load(cache, allow_pickle=False)
        if existing.shape != (len(catalog.courses), DIMENSION) or not np.isfinite(existing).all():
            raise ValueError(f"Invalid index cache: {cache}")
        return existing

    texts = {}
    for index, course in enumerate(catalog.courses):
        texts.setdefault(course_text(course), []).append(index)
    ordered = sorted(texts, key=len)
    vectors = np.empty((len(catalog.courses), DIMENSION), dtype=np.float32)
    for offset in range(0, len(ordered), batch_size):
        batch = ordered[offset:offset + batch_size]
        for text, vector in zip(batch, encoder.encode(batch), strict=True):
            vectors[texts[text]] = vector
        if progress and (offset // batch_size % 40 == 0 or offset + batch_size >= len(ordered)):
            progress(min(offset + batch_size, len(ordered)), len(ordered))

    cache.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=cache.parent, suffix=".npy", delete=False) as target:
        temporary = Path(target.name)
    try:
        np.save(temporary, vectors, allow_pickle=False)
        temporary.replace(cache)
    finally:
        temporary.unlink(missing_ok=True)
    return vectors


def publish(dsn, catalog, key, vectors):
    if len(vectors) != len(catalog.courses):
        raise ValueError("The number of vectors must match the course catalog")
    with psycopg.connect(dsn, connect_timeout=10) as db:
        db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (key,))
        db.execute("DELETE FROM catalog.course_embedding WHERE index_key = %s", (key,))
        for offset in range(0, len(vectors), 256):
            courses = catalog.courses[offset : offset + 256]
            db.execute(
                """
                INSERT INTO catalog.course_embedding (index_key, subject_code, embedding)
                SELECT %s, subject_code, embedding::vector
                FROM unnest(%s::text[], %s::text[]) AS rows (subject_code, embedding)
                """,
                (key, [course["subject_code"] for course in courses],
                 [vector_text(vector) for vector in vectors[offset : offset + 256]]),
            )


def active_catalog(path=None):
    dsn = os.getenv("KU_DB_MAIN_DSN")
    if dsn and not path:
        return load_db_main(dsn, os.getenv("KU_DB_MAIN_BATCH_SHA256"))[0]
    return Catalog(path or ROOT / "data" / "catalog.json.gz")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, help="Override the catalog source with a local snapshot")
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--publish", action="store_true", help="Write the index to KU_SEMANTIC_WRITER_DSN")
    args = parser.parse_args()
    writer = os.getenv("KU_SEMANTIC_WRITER_DSN")
    if args.publish and not writer:
        parser.error("--publish requires KU_SEMANTIC_WRITER_DSN")
    catalog = active_catalog(args.catalog)
    key = index_key(catalog)
    cache = ROOT / ".local" / "semantic" / f"{key}.npy"
    print(f"{catalog.metadata['dataset_version']} · {len(catalog.courses)} courses", flush=True)
    vectors = prepare_embeddings(
        catalog, SbertEncoder(threads=args.threads), cache,
        progress=lambda done, total: print(f"Encoded {done}/{total} unique texts", flush=True),
    )
    if args.publish:
        publish(writer, catalog, key, vectors)
    print(f"Index {key} · {len(vectors)} vectors: {cache}", flush=True)


if __name__ == "__main__":
    main()
