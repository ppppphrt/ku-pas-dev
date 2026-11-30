"""Course lookup for the GE 2567 planning checklist."""

from collections import defaultdict
from typing import Annotated

from pydantic import Field, StringConstraints

from schemas import StrictModel

CourseCode = Annotated[str, StringConstraints(pattern=r"^\d{8}(?:-\d{2})?$")]


class GEProgressRequest(StrictModel):
    codes: list[CourseCode] = Field(max_length=120)


def lookup_ge_courses(catalog, ge, codes):
    by_base = defaultdict(list)
    for course in catalog.by_code.values():
        if course["campus"] == "บางเขน":
            by_base[course["subject_code"].split("-")[0]].append(course)

    results = []
    for code in dict.fromkeys(codes):
        matching = by_base.get(code, []) if "-" not in code else [
            course for course in by_base.get(code.split("-")[0], [])
            if course["subject_code"] == code
        ]
        verified = [
            course for course in matching
            if ge.courses.get(course["subject_code"], {}).get("status") == "verified"
        ]
        candidates = verified or matching
        signatures = {
            (course["credits"], tuple(sorted(
                ge.courses.get(course["subject_code"], {}).get("competencies", [])
            )) if verified else ())
            for course in candidates
        }
        course = candidates[0] if len(signatures) == 1 else None
        results.append({
            "code": code,
            "status": (
                "ambiguous" if candidates and not course else
                "verified" if verified else "unverified" if course else "missing"
            ),
            "matched_codes": [row["subject_code"] for row in candidates],
            "subject_name_th": course["subject_name_th"] if course else "",
            "subject_name_en": course["subject_name_en"] if course else "",
            "credits": course["credits"] if course else None,
            "competencies": sorted(ge.courses[course["subject_code"]]["competencies"])
            if course and verified else [],
        })
    return {
        "courses": results,
        "source": ge.metadata.get("source_name"),
        "status": ge.metadata.get("status", "available"),
    }
