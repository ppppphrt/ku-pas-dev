"""Rank precomputed course embeddings using PostgreSQL pgvector cosine distance."""

import hashlib
import json
import re
import unicodedata

import psycopg

from semantic_model import MODEL_REVISION, SbertEncoder

PREPROCESSING_VERSION = "course-text-v1"
UNAVAILABLE = "Interest search is unavailable. You can search by course code or name."
PREREQUISITE = re.compile(
    r"(?:^|(?<=[.!?])\s+|[\n;]+)\s*"
    r"(?:prerequisites?\s*[:：]|(?:วิชาที่ต้องเรียนมาก่อน|วิชาบังคับก่อน)\s*[:：]?)"
    r"[^\n;]*",
    flags=re.IGNORECASE,
)


def clean_text(value):
    value = unicodedata.normalize("NFC", value)
    value = "".join(
        char if char in "\n\r\t" or not unicodedata.category(char).startswith("C") else " "
        for char in value
    )
    return " ".join(value.split())


def course_text(course):
    names = [clean_text(course[key]) for key in ("subject_name_th", "subject_name_en")]
    descriptions = [
        clean_text(PREREQUISITE.sub(" ", course[key]))
        for key in ("subject_desc_th", "subject_desc_en")
    ]
    parts = list(dict.fromkeys(filter(None, (*names, *descriptions))))
    if not any(descriptions):
        parts.append(course["subject_code"])
    parts.append(clean_text(course["faculty"] or ""))
    return " · ".join(filter(None, parts))


def index_key(catalog):
    records = [(row["subject_code"], course_text(row)) for row in catalog.courses]
    content = json.dumps(
        [MODEL_REVISION, PREPROCESSING_VERSION, catalog.metadata["dataset_version"], records],
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def vector_text(vector):
    return "[" + ",".join(format(float(value), ".9g") for value in vector) + "]"


class PostgresSemantic:
    def __init__(self, dsn, catalog):
        self.dsn = dsn
        self.key = index_key(catalog)
        self.codes = [course["subject_code"] for course in catalog.courses]
        self.indices = {code: index for index, code in enumerate(self.codes)}
        with psycopg.connect(self.dsn, connect_timeout=5) as db:
            db.execute("SET TRANSACTION READ ONLY")
            db.execute("SET LOCAL statement_timeout = '5s'")
            count, = db.execute(
                "SELECT count(*) FROM catalog.course_embedding WHERE index_key = %s",
                (self.key,),
            ).fetchone()
        if not self.codes or count != len(self.codes):
            raise ValueError("No complete semantic index for the active course catalog")
        self.encoder = SbertEncoder()

    def rank(self, query, indices, threshold):
        query = clean_text(query)
        if not indices or not query:
            return []
        try:
            embedding = self.encoder.encode([query])[0]
        except Exception as error:
            raise RuntimeError(UNAVAILABLE) from error
        codes = [self.codes[index] for index in indices]
        try:
            with psycopg.connect(self.dsn, connect_timeout=5) as db:
                db.execute("SET TRANSACTION READ ONLY")
                db.execute("SET LOCAL statement_timeout = '8s'")
                rows = db.execute(
                    """
                    WITH scores AS MATERIALIZED (
                        SELECT subject_code, 1 - (embedding <=> %s::vector) AS score
                        FROM catalog.course_embedding
                        WHERE index_key = %s AND subject_code = ANY(%s::text[])
                    )
                    SELECT subject_code, score FROM scores WHERE score >= %s
                    ORDER BY score DESC, subject_code
                    """,
                    (vector_text(embedding), self.key, codes, threshold),
                ).fetchall()
        except psycopg.Error as error:
            raise RuntimeError(UNAVAILABLE) from error
        return [(self.indices[code], score) for code, score in rows]
