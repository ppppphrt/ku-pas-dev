"""Retrieve reviewed, source-linked answers to general KU-PAS questions."""

import json
import re
from functools import lru_cache
from pathlib import Path

TOPICS = {
    "prerequisite-retake": (
        r"(?:ติด|ได้|สอบตก|เกรด)\s*f(?![a-z]).{0,70}(?:ลง|เรียน).{0,40}(?:คู่|พร้อม|ควบ|ต่อ)"
        r"|(?:วิชาบังคับก่อน|prerequisite).{0,50}\bf\b"
        r"|\b(?:failed|got an f).{0,60}prerequisite"
        r"|ถอนวิชาบังคับก่อน.{0,40}(?:พร้อม|วิชาต่อเนื่อง|วิชาถัดไป)"
    ),
    "prerequisite": (
        r"วิชาบังคับก่อน\s*(?:คืออะไร|หมายถึงอะไร|คือวิชา\s*ge)"
        r"|(?:คืออะไร|หมายถึงอะไร)\s*วิชาบังคับก่อน"
        r"|\b(?:what (?:is|are)|define)\s+(?:a |course )?prerequisites?\b"
    ),
    "credit-limit": (
        r"(?:ลงทะเบียน|ลงเรียน|ลงได้).{0,22}(?:สูงสุดกี่|มากสุดกี่|ได้กี่|ไม่เกินกี่|เกิน\s*\d+|กี่)\s*หน่วยกิต"
        r"|(?:กี่|สูงสุดกี่)\s*หน่วยกิต.{0,15}(?:ต่อเทอม|ต่อภาค)"
        r"|\b(?:maximum credit load|credit limit per (?:term|semester)|how many credits can i (?:take|register))\b"
    ),
    "registration": (
        r"เงื่อนไข(?:การ)?ลงทะเบียน(?!\s*(?:เรียน\s*)?(?:ราย)?วิชา)"
        r"|(?:เช็ก|ตรวจ|ดู)(?:อะไรบ้าง)?ก่อนลงทะเบียน(?:ต้องเช็กอะไร|ต้องดูอะไร)?"
        r"|ลงทะเบียน(?:เรียน)?(?:ต้อง|ควร)\s*(?:เช็ก|ตรวจ|ดู)อะไร"
        r"|วิธีลงทะเบียนเรียน(?:ใน\s*myku)?"
        r"|\b(?:registration requirements|what to check before registering|how (?:do i|to) register(?: for courses)?)\b"
    ),
    "general-education": (
        r"(?:ge|วิชาศึกษาทั่วไป)\s*(?:คืออะไร|หมายถึงอะไร|ต่างจากวิชาภาคยังไง)"
        r"|วิชาภาค\s*ต่างจาก\s*(?:ge|วิชาศึกษาทั่วไป)"
        r"|\bwhat is (?:a )?(?:ge|general education)(?: course)?\b"
    ),
    "degree-progress": (
        r"(?:วิธีดู|ดูยังไง|อธิบาย)\s*(?:กราฟแผนหลักสูตร|กราฟความครบถ้วน|แผนหลักสูตร)"
        r"|(?:กราฟแผนหลักสูตร|กราฟความครบถ้วน)\s*(?:อ่านยังไง|ดูยังไง|คืออะไร)"
        r"|\bhow (?:do i|to) read (?:the |my )?(?:degree plan|curriculum) graph\b"
    ),
}
TOPICS = {key: re.compile(pattern, re.I) for key, pattern in TOPICS.items()}


@lru_cache(maxsize=1)
def articles():
    path = Path(__file__).parent / "data" / "knowledge_base.json"
    return json.loads(path.read_text(encoding="utf-8"))


def find_article(question):
    if re.search(r"(?<!\d)\d{8}(?:-\d{2})?(?!\d)", question):
        return None
    for key, pattern in TOPICS.items():
        if pattern.search(question):
            return articles()[key]
    return None


def article_sources(article, language):
    return [{"label": source[language], "url": source["url"]} for source in article["sources"]]
