"""Private curriculum progress and prerequisite assessment from KU-EDU."""

import re
from collections import defaultdict
from typing import Literal

from fastapi import Header, HTTPException, Request
from pydantic import Field

from enrollments import SemesterRequest, UpstreamError
from ku_student import available as student_login_available
from kuedu_academic import (
    AcademicRequestError,
    Grade,
    Group,
    PlanSubject,
    Relation,
    load_inputs,
    parse_rows,
)
from schemas import StrictModel
from ske_demo import demo_rows

PASSING = {"A", "B+", "B", "C+", "C", "D+", "D", "S", "P"}
KNOWN_NONPASSING = {"F", "W", "U", "I", "N", "NP", "-", ""}
COURSE_CODE = re.compile(r"\d{8}(?:-\d{2})?")


def code(value):
    return value.strip()


def base(value):
    return value.partition("-")[0]


def code_index(codes):
    index = defaultdict(list)
    for item in codes:
        index[base(item)].append(item)
    return index


def match_code(reference, choices, index):
    """Bridge old eight-digit codes only where both versions can be resolved."""
    if reference in choices:
        return reference
    matches = index.get(base(reference), [])
    if len(matches) == 1 and ("-" not in reference or "-" not in matches[0]):
        return matches[0]
    return None


def grade_year(value):
    # Older exports can use a two-digit Buddhist Era year.
    if 0 <= value <= 99:
        return value + 2500
    if 2500 <= value <= 2700:
        return value
    raise ValueError("Unexpected academic year")


def campus_key(value):
    name = re.sub(r"\s+", "", (value or "").casefold())
    return name.removeprefix("มหาวิทยาลัยเกษตรศาสตร์").removeprefix("วิทยาเขต")


def belongs_to(group, ancestor):
    return group == ancestor or group.startswith(ancestor + ".")


def course_group(groups):
    """Count one course once. A child label can also satisfy its ancestor."""
    specific = [g for g in groups if not any(h != g and belongs_to(h, g) for h in groups)]
    return specific[0] if len(specific) == 1 else None


def progress_report(catalog, period, inputs, *, sample=False):
    major, campus, grades, groups, plan_subjects, relations, enrollment, *entry = inputs
    campus_identity = campus_key(campus)
    group_map = {g.group_no: g for g in groups}
    if not group_map or not plan_subjects:
        raise ValueError("Curriculum structure or course list is unavailable")

    subjects = {}
    memberships = defaultdict(set)
    plan_periods = defaultdict(set)
    for row in plan_subjects:
        subject = code(row.subject_code)
        if not COURSE_CODE.fullmatch(subject):
            raise ValueError("Unexpected curriculum course identity")
        subjects.setdefault(subject, row)
        memberships[subject].add(row.group_no)
        if row.class_year > 0 and row.semester in (1, 2, 3):
            plan_periods[subject].add((row.class_year, row.semester))
    plan_index = code_index(subjects)
    catalog_index = code_index(catalog.by_code)
    target = period.academic_year, period.semester

    attempts = defaultdict(list)
    loose_attempts = defaultdict(list)
    for row in grades:
        when = grade_year(row.academic_year), row.semester
        if when >= target:
            continue
        identity = code(row.subject_code)
        resolved = match_code(identity, subjects, plan_index)
        item = when, row.grade.strip().upper()
        if resolved:
            attempts[resolved].append(item)
        else:
            loose_attempts[identity].append(item)

    loose_index = code_index(loose_attempts)

    def grade_attempt(identity):
        if identity in subjects:
            history = attempts.get(identity, [])
        else:
            resolved = match_code(identity, loose_attempts, loose_index)
            history = loose_attempts.get(resolved, [])
        passed = [item for item in history if item[1] in PASSING]
        return max(passed or history, default=(None, ""), key=lambda item: item[0])

    registered = {}
    for row in enrollment:
        if row["enroll_status"].strip().upper() != "A":
            continue
        identity = code(row["subject_code"])
        item = registered.setdefault(identity, {
            "subject_code": identity,
            "subject_name": row["subject_name"],
            "enroll_status": "A",
            "schedules": [],
        })
        for schedule in row["schedules"] or [""]:
            if schedule not in item["schedules"]:
                item["schedules"].append(schedule)
    registered_in_plan = {
        match_code(identity, subjects, plan_index) for identity in registered
    }
    prerequisites = defaultdict(dict)
    unresolved_requirements = relations is None
    for relation in relations or ():
        target_code = match_code(code(relation.subject_code), subjects, plan_index)
        if not target_code:
            unresolved_requirements = True
            continue
        reference = code(relation.preco_code)
        resolved = match_code(reference, subjects, plan_index)
        ambiguous = not resolved and "-" not in reference and bool(plan_index.get(base(reference)))
        resolved = resolved or reference
        kind = relation.preco_type.strip().casefold()
        _, passed = grade_attempt(resolved)
        uncertain_grade = (
            not passed and len(plan_index.get(base(reference), [])) > 1
            and base(reference) in loose_attempts
        )
        if ambiguous or uncertain_grade or kind not in {"pre", "co"} or not COURSE_CODE.fullmatch(reference):
            status = "review"
        elif passed in PASSING:
            status = "satisfied"
        elif kind == "co":
            status = "concurrent"
        elif passed == "F":
            status = "approval"
        else:
            status = "blocked"
        prerequisites[target_code][(resolved, kind)] = {
            "code": resolved,
            "name": relation.preco_name,
            "type": kind,
            "status": status,
        }
        if sample and relation.demo_alternative:
            prerequisites[target_code][(resolved, kind)]["alternative"] = relation.demo_alternative

    courses = []
    earned_by_group = defaultdict(float)
    uncertain = set()
    for identity, course in subjects.items():
        catalog_code = (
            course.demo_catalog_code if sample and course.demo_catalog_code in catalog.by_code
            else match_code(identity, catalog.by_code, catalog_index)
        )
        available = catalog.by_code.get(catalog_code, {})
        group = course_group(memberships[identity])
        when, grade = grade_attempt(identity)
        is_registered = identity in registered_in_plan
        credit = (
            course.demo_credits if sample and course.demo_credits is not None
            else available.get("credits")
        )
        if grade in PASSING:
            state = "passed"
            if group not in group_map or credit is None:
                uncertain.add(identity)
            else:
                earned_by_group[group] += credit
        elif is_registered:
            state = "in_progress"
        elif grade == "F":
            state = "failed"
        elif grade == "W":
            state = "withdrawn"
        else:
            state = "pending"
        if grade and grade not in PASSING and grade not in KNOWN_NONPASSING:
            uncertain.add(identity)
        courses.append({
            "code": identity,
            "catalog_code": catalog_code,
            "name": course.subject_name,
            "name_en": (course.demo_name_en if sample else None) or available.get("subject_name_en", ""),
            "group": group,
            "grade": grade or None,
            "grade_period": {"academic_year": when[0], "semester": when[1]} if when else None,
            "plan_periods": [
                {"class_year": year, "semester": semester}
                for year, semester in sorted(plan_periods[identity])
            ],
            "state": state,
            "credits": credit,
            "requirements": list(prerequisites[identity].values()),
            "sections": [
                section for section in available.get("sections", [])
                if campus_identity and campus_key(section.get("campus")) == campus_identity
                and section["schedule_complete"] and section["time_slots"]
            ],
        })

    unmatched = sorted({
        identity for identity, history in loose_attempts.items()
        if any(value in PASSING or value not in KNOWN_NONPASSING for _, value in history)
    } | uncertain)
    children = defaultdict(list)
    for group in group_map:
        parent = max(
            (other for other in group_map if group != other and belongs_to(group, other)),
            key=len, default=None,
        )
        children[parent].append(group)

    def count_group(identity):
        row = group_map[identity]
        own = earned_by_group[identity]
        subgroups = [count_group(child) for child in children[identity]]
        earned = own + sum(group["earned"] for group in subgroups)
        maximum = row.group_max_credits
        if maximum > 0:
            earned = min(maximum, earned)
        remaining = max(
            0, row.group_min_credits - earned, sum(group["remaining"] for group in subgroups)
        )
        return {
            "id": identity, "name": row.group_name, "earned": earned,
            "required": row.group_min_credits, "remaining": remaining, "children": subgroups,
        }

    totals = [count_group(group) for group in children[None]]
    # Keep the full transcript server-side. Also suppress repeats of electives
    # that are not explicit nodes in the curriculum graph.
    completed = {
        base(code(row.subject_code)) for row in grades
        if (grade_year(row.academic_year), row.semester) < target
        and row.grade.strip().upper() in PASSING and COURSE_CODE.fullmatch(code(row.subject_code))
    }
    start = entry[0] if entry else None
    if start is not None and 0 <= start <= 99:
        start += 2500
    year = period.academic_year - start + 1 if start and 2500 <= start <= period.academic_year else None
    return {
        "sample": sample,
        "program": major,
        "class_year": year,
        "completed_bases": sorted(completed),
        "campus": campus,
        "period": period.model_dump(),
        "groups": totals,
        "earned": sum(group["earned"] for group in totals),
        "remaining": sum(group["remaining"] for group in totals),
        "review_codes": unmatched,
        "requirements_incomplete": unresolved_requirements,
        "prerequisites_unavailable": relations is None,
        "courses": courses,
        "enrolled": list(registered.values()),
    }


def demo_inputs(period):
    a, b, c, d = "01001241-64", "01005101-67", "01001251-64", "01001317-67"
    e = "01001348-64"
    return (
        "ตัวอย่างเพื่อทดลอง / Sample study plan",
        "บางเขน",
        parse_rows(Grade, [
            {"subject_code": a, "grade": "F", "academic_year": period.academic_year - 1, "semester": 2},
            {"subject_code": d, "grade": "A", "academic_year": period.academic_year - 1, "semester": 2},
        ]),
        parse_rows(Group, [
            {"group_no": "1", "group_name": "วิชาเฉพาะ / Program courses", "group_min_credits": 9, "group_max_credits": 9},
            {"group_no": "2", "group_name": "ศึกษาทั่วไป / General education", "group_min_credits": 3, "group_max_credits": 3},
        ]),
        parse_rows(PlanSubject, [
            {"subject_code": identity, "subject_name": title, "group_no": group, "class_year": year, "semester": semester}
            for identity, title, group, year, semester in (
                (a, "ทัศนมิติในการส่งเสริมการเกษตร", "1", 1, 1),
                (b, "เทคโนโลยีเกษตรสมัยใหม่", "1", 2, 1),
                (c, "การสื่อสารและถ่ายทอดเทคโนโลยีเพื่อการส่งเสริมการเกษตร", "1", 1, 1),
                (d, "ผู้นำกับการพัฒนาภาคการเกษตร", "2", 1, 2),
                (e, "การส่งเสริมการเกษตรอัจฉริยะ", "1", 3, 1),
            )
        ]),
        parse_rows(Relation, [
            {"subject_code": b, "preco_code": a, "preco_name": "ทัศนมิติในการส่งเสริมการเกษตร", "preco_type": "pre"},
            {"subject_code": c, "preco_code": a, "preco_name": "ทัศนมิติในการส่งเสริมการเกษตร", "preco_type": "co"},
            {"subject_code": e, "preco_code": b, "preco_name": "เทคโนโลยีเกษตรสมัยใหม่", "preco_type": "pre"},
        ]),
        [],
    )


class GradeAccess(StrictModel):
    student_code: str = Field(pattern=r"^[0-9]{10}$")
    consent: Literal[True]


class PilotLogin(GradeAccess, SemesterRequest):
    pass


def install_routes(app):
    def report(period, student=None, track=None):
        catalog = app.state.catalog
        if catalog is None:
            raise HTTPException(503, "The course catalog is temporarily unavailable.")
        try:
            if track:
                groups, subjects, relations, grades, slots, source = demo_rows(period, track)
                inputs = (
                    "วิศวกรรมซอฟต์แวร์และความรู้ (หลักสูตรนานาชาติ)", "บางเขน",
                    parse_rows(Grade, grades), parse_rows(Group, groups),
                    parse_rows(PlanSubject, subjects), parse_rows(Relation, relations), [],
                )
                return {
                    **progress_report(catalog, period, inputs, sample=True),
                    "sample_source": source,
                    "elective_slots": slots,
                }
            inputs = (
                demo_inputs(period) if student is None
                else load_inputs(app.state.enrollments, student, period)
            )
            return progress_report(catalog, period, inputs, sample=student is None)
        except AcademicRequestError as error:
            # Only a static KU endpoint and status, never the payload or upstream message.
            raise HTTPException(
                504 if error.status == 504 else 502,
                f"KU-EDU request failed at {error.endpoint} (status {error.status}).",
            ) from None
        except UpstreamError as error:
            raise HTTPException(
                504 if error.status == 504 else 502,
                "KU-EDU did not return the grades or curriculum for this plan. Check the pilot permissions and try again.",
            ) from None
        except (ValueError, TypeError, KeyError):
            raise HTTPException(502, "The curriculum data is incomplete or invalid.") from None

    def authorized_student(body, key):
        student = app.state.enrollments.student(key, degree_plan=True)
        if body.student_code != student:
            raise HTTPException(403, "Invalid or expired student access code.")
        return student

    @app.post("/degree-plan/grade-check", tags=["Degree plan"])
    def grade_check(body: GradeAccess, key: str | None = Header(None, alias="X-Enrollment-Key", max_length=256)):
        """Check the scoped KU-EDU call independently, without returning a transcript."""
        student = authorized_student(body, key)
        service = app.state.enrollments
        stage = "service_login"
        try:
            service.token()
            stage = "grades"
            rows = service.request("/std/grades", {"student_code": student})
            grades = parse_rows(Grade, rows)
        except UpstreamError as exc:
            reason = {401: "unauthorized", 403: "forbidden", 404: "not_found",
                      422: "invalid_request", 504: "timeout"}.get(exc.status, "unavailable")
            raise HTTPException(504 if exc.status == 504 else 502, f"{stage}:{reason}") from None
        except (TypeError, ValueError):
            raise HTTPException(502, "grades:unexpected_response") from None
        return {"source": "KU-EDU", "has_records": bool(grades),
                "has_results": any(row.grade.strip() not in ("", "-") for row in grades)}

    @app.post("/degree-plan/pilot", tags=["Degree plan"])
    def pilot_login(body: PilotLogin, key: str | None = Header(None, alias="X-Enrollment-Key", max_length=256)):
        student = authorized_student(body, key)
        # Never forward a user-supplied identifier or extra fields to KU-EDU.
        return report(SemesterRequest(academic_year=body.academic_year, semester=body.semester), student)

    @app.post("/degree-plan/report", tags=["Degree plan"])
    def private_report(period: SemesterRequest, key: str | None = Header(None, alias="X-Enrollment-Key", max_length=256)):
        student = app.state.enrollments.student(key, degree_plan=True)
        return report(period, student)

    @app.post("/degree-plan/student-report", tags=["Degree plan"])
    def student_report(period: SemesterRequest, request: Request):
        if not student_login_available(app):
            raise HTTPException(503, "University student sign-in is not configured.")
        session = app.state.ku_student.student(request)
        if not session:
            raise HTTPException(401, "Sign in with your university student account.")
        return report(period, session["sub"])

    @app.post("/degree-plan/demo", tags=["Degree plan"])
    def sample_report(period: SemesterRequest, track: Literal["coop", "exchange"] | None = None):
        return report(period, track=track)
