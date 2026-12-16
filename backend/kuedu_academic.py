"""Server-only KUEDU adapter. Caller must resolve the student from an authorized grant or session."""

from concurrent.futures import ThreadPoolExecutor

from pydantic import BaseModel, Field


class StudentPlan(BaseModel):
    student_code: str
    plan_id: int = Field(gt=0)
    entrance_year: int | None = None
    major_name_th: str
    campus_name_th: str


class Grade(BaseModel):
    subject_code: str
    academic_year: int
    semester: int = Field(ge=1, le=3)
    grade: str


class Group(BaseModel):
    group_no: str
    group_name: str
    group_min_credits: int = Field(ge=0)
    group_max_credits: int = Field(ge=0)


class PlanSubject(BaseModel):
    subject_code: str
    subject_name: str
    group_no: str
    class_year: int
    semester: int
    demo_name_en: str | None = None
    demo_credits: int | None = None
    demo_catalog_code: str | None = None


class Relation(BaseModel):
    subject_code: str
    preco_code: str
    preco_name: str
    preco_type: str
    demo_alternative: str | None = None


def parse_rows(model, rows):
    if not isinstance(rows, list):
        raise ValueError("Expected a KU-EDU list")
    return [model.model_validate(row) for row in rows]


def load_inputs(service, student_code, period):
    student = {"student_code": student_code}
    with ThreadPoolExecutor(max_workers=4) as pool:
        status = pool.submit(service.request, "/std/status", student)
        grades = pool.submit(service.request, "/std/grades", student)
        enrollment = pool.submit(service.lookup, student_code, period)
        plan = StudentPlan.model_validate(status.result())
        if plan.student_code != student_code:
            raise ValueError("KU-EDU returned a different student")
        payload = {"plan_id": plan.plan_id}
        groups = pool.submit(service.request, "/cur/structure", payload)
        subjects = pool.submit(service.request, "/cur/plan/subjects", payload)
        relations = pool.submit(service.request, "/cur/preco/subjects", payload)
        return (
            plan.major_name_th,
            plan.campus_name_th,
            parse_rows(Grade, grades.result()),
            parse_rows(Group, groups.result()),
            parse_rows(PlanSubject, subjects.result()),
            parse_rows(Relation, relations.result()),
            enrollment.result(),
            plan.entrance_year,
        )
