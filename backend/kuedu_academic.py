"""Server-only KUEDU adapter. Caller must resolve the student from an authorized grant or session."""

from concurrent.futures import ThreadPoolExecutor

from pydantic import BaseModel, Field

from enrollments import UpstreamError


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


class AcademicRequestError(UpstreamError):
    def __init__(self, endpoint, status):
        super().__init__(status)
        self.endpoint = endpoint


def academic_request(service, endpoint, payload):
    try:
        return service.request(endpoint, payload)
    except UpstreamError as exc:
        raise AcademicRequestError(endpoint, exc.status) from None


def optional_relations(future):
    # None means we could not check. An empty successful list is distinct.
    try:
        return parse_rows(Relation, future.result())
    except AcademicRequestError as exc:
        if exc.status != 429 and not 500 <= exc.status < 600:
            raise
    except (ValueError, TypeError):
        # Never use a partially parsed dependency graph.
        pass
    return None


def load_inputs(service, student_code, period):
    student = {"student_code": student_code}
    with ThreadPoolExecutor(max_workers=4) as pool:
        status = pool.submit(academic_request, service, "/std/status", student)
        grades = pool.submit(academic_request, service, "/std/grades", student)
        enrollment = pool.submit(service.lookup, student_code, period)
        plan = StudentPlan.model_validate(status.result())
        if plan.student_code != student_code:
            raise ValueError("KU-EDU returned a different student")
        payload = {"plan_id": plan.plan_id}
        groups = pool.submit(academic_request, service, "/cur/structure", payload)
        subjects = pool.submit(academic_request, service, "/cur/plan/subjects", payload)
        relations = pool.submit(academic_request, service, "/cur/preco/subjects", payload)
        return (
            plan.major_name_th,
            plan.campus_name_th,
            parse_rows(Grade, grades.result()),
            parse_rows(Group, groups.result()),
            parse_rows(PlanSubject, subjects.result()),
            optional_relations(relations),
            enrollment.result(),
            plan.entrance_year,
        )
