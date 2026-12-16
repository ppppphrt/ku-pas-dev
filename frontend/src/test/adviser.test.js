import { it, expect } from "vitest";
import {
  academicIntent,
  advise,
  alternativesFor,
  omittedSubjects,
} from "../utils/adviser";
import { command } from "../utils/chatActions";
import { resolvePlanCourse } from "../utils/degreePlan";
const th = (a) => a;
function subject(code, name, state = "pending", pre) {
  return {
    code,
    name,
    state,
    group: "1",
    sections: [],
    credits: 3,
    plan_periods: [{ class_year: 4, semester: 2 }],
    requirements: pre ? [{ type: "pre", code: pre, status: "blocked" }] : [],
  };
}
const first = subject("01219114", "การโปรแกรมคอมพิวเตอร์ I", "in_progress");
const second = subject(
  "01219116",
  "การโปรแกรมคอมพิวเตอร์ II",
  "pending",
  first.code,
);
const report = {
  class_year: 4,
  period: { academic_year: 2569, semester: 2 },
  enrolled: [],
  groups: [{ id: "1", remaining: 12 }],
  courses: [
    first,
    second,
    subject("01219241", "โครงงาน", "pending", second.code),
    subject("01219242", "การออกแบบ"),
    subject("01219243", "ธุรกิจ", "passed"),
  ],
};
it.each(["คอม 1", "คอมโปร ๑", "คอมพิวเตอร์โปรแกรมมิ่ง 1", "comp prog I"])(
  "recognizes %s and preserves withdrawal context",
  (name) => {
    const q = "ถ้าถอน" + name + " ออกไป จะต้องเรียนเพิ่มปีมั้ย";
    expect(academicIntent(q)).toBeTruthy();
    const result = advise(q, report, [], null, th);
    expect(result.scenario?.code).toBe(first.code);
    expect(result.text).toContain("ปี 6 เทอม 1");
    expect(result.text).toContain("01219241");
    expect(
      advise("แล้วจะกระทบอะไรบ้าง", report, [], result.scenario, th).text,
    ).toContain("01219116");
    expect(
      advise(q, { ...report, class_year: 1 }, [], null, th).text,
    ).toContain("ยังอยู่ในกรอบ");
    expect(
      advise(q, { ...report, class_year: null }, [], null, th).text,
    ).toContain("ยังประเมินปีจบไม่ได้");
  },
);
it("asks for the exact version and does not confuse a lecture with its lab", () => {
  const other = { ...first, code: "01219114-66" };
  const both = { ...report, courses: [...report.courses, other] };
  const options = advise("ถ้าถอนคอม 1", both, [], null, th);
  expect(options.scenario.choices).toHaveLength(2);
  expect(advise("2", both, [], options.scenario, th).scenario.code).toBe(
    other.code,
  );
  expect(
    resolvePlanCourse("คอม 1", [
      subject("01219115", "ปฏิบัติการการโปรแกรมคอมพิวเตอร์ I"),
    ]).course,
  ).toBeNull();
});
it("changes suggestions after passing a course and excludes blocked and external credits", () => {
  expect(alternativesFor(report, []).map((x) => x.course.name)).toEqual([
    "การออกแบบ",
  ]);
  const other = {
    ...report,
    completed_bases: ["99999999"],
    courses: report.courses.map((c) =>
      c.name === "การออกแบบ"
        ? { ...c, state: "passed" }
        : c.name === "ธุรกิจ"
          ? { ...c, state: "pending" }
          : c,
    ),
  };
  expect(alternativesFor(other, []).map((x) => x.course.name)).toEqual([
    "ธุรกิจ",
  ]);
  expect(omittedSubjects(other)).toContain("99999999");
  expect(advise("ถ้าถอนการออกแบบ", other, [], null, th).text).toContain(
    "ผ่านแล้ว",
  );
  expect(academicIntent("อยากเปิดร้านกาแฟ ควรเรียนวิชาอะไรดี")).toBe(false);
  expect(academicIntent("ถามแผนการเรียน")).toBe(true);
});
it.each([
  ["เพิ่มรายวิชา", "add"],
  ["จัดตารางก่อนลงทะเบียน", "plan"],
  ["หา GE เพิ่มจากตารางที่มี", "fit"],
  ["ดูวิชา GE ตามสมรรถนะ", "competency"],
  ["ตารางของฉัน", "list"],
  ["ลบวิชา คอมโปร 1", "remove"],
])("recognizes %s", (q, kind) => expect(command(q)?.kind).toBe(kind));

it("continues a what-if with another nickname, then answers a specific grade privately", () => {
  const r = advise("ถ้าถอนคอมโปร 1", report, [], null, th);
  const follow = "แล้วคอม 2 ล่ะ";
  expect(academicIntent(follow, r.scenario)).toBeTruthy();
  const secondResult = advise(follow, report, [], r.scenario, th);
  expect(secondResult.scenario.code).toBe(second.code);
  const graded = {
    ...report,
    courses: [
      {
        ...first,
        state: "passed",
        grade: "B+",
        grade_period: { academic_year: 2568, semester: 1 },
      },
    ],
  };
  expect(advise("คอม 1 ได้เกรดอะไร", graded, [], null, th).text).toContain(
    "B+ · 1/2568",
  );
});
