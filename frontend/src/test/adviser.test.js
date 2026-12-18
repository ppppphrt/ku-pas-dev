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

it("uses grades and gaps during an outage without assuming eligibility or a complete graph", () => {
  const partial = {
    ...report,
    prerequisites_unavailable: true,
    requirements_incomplete: true,
    completed_bases: ["01219243"],
    courses: [
      ...report.courses.map((c) => ({ ...c, requirements: [] })),
      { ...subject("01219001", "พื้นฐาน", "failed"), grade: "F" },
      { ...subject("01219002", "ผลไม่ครบ"), grade: "I" },
    ],
  };
  const rows = alternativesFor(partial, []);
  expect(rows[0].course.code).toBe("01219001");
  expect(rows.every(({ fit }) => fit.status === "unverified")).toBe(true);
  const answer = advise("เทอมนี้ควรลงอะไรดี", partial, [], null, th).text;
  expect(answer).toContain("พื้นฐาน");
  expect(answer).toContain("ยังตรวจวิชาบังคับก่อน");
  expect(answer).not.toMatch(/01219114|01219243|01219002/);
  const withdrawal = advise(
    "ถ้าถอนคอม 1 จะต้องเรียนเพิ่มปีมั้ย",
    partial,
    [],
    null,
    th,
  );
  expect(withdrawal.text).toContain("ยังยืนยันไม่ได้");
  expect(withdrawal.text).not.toMatch(/กระทบ 0|ปี 6|ไม่กระทบ/);
  expect(
    advise("แล้วควรลงอะไรแทน", partial, [], withdrawal.scenario, th).text,
  ).toContain("พื้นฐาน");
});

it.each([
  ["ช่วยจัดตารางเรียนเทอมนี้หน่อย", "เทอมนี้"],
  ["เทอมหน้าช่วยจัดตารางให้หน่อยได้ไหมครับ?", "เทอมหน้า"],
  ["อยากให้ช่วยจัดตารางเรียนภาคเรียนที่ 2/2569 ค่ะ", "ภาคเรียนที่ 2/2569"],
  ["จัดตารางเรียนซัมเมอร์ให้ที", "ซัมเมอร์"],
  ["จัดตารางเรียนให้เทอมนี้หน่อยครับ", "เทอมนี้"],
  ["plan my schedule this semester", "this semester"],
])("collects courses instead of looking up a semester in %s", (text, term) => {
  expect(command(text)).toMatchObject({ kind: "plan", term, arg: "" });
});
it("keeps scheduling context for short replies and respects explicit commands", () => {
  const pending = { kind: "collect", action: "plan", term: "เทอม 2/2569" };
  for (const reply of [
    "ยังไม่มีครับ",
    "ยังไม่รู้จะลงอะไรดี",
    "ช่วยเลือกให้",
    "ยังไม่แน่ใจ ช่วยเลือกจากแผนให้หน่อย",
    "ตามแผนเลย",
    "วิชาที่ยังไม่ผ่าน",
  ]) {
    expect(command(reply, pending)).toEqual({
      kind: "suggestPlan",
      term: pending.term,
    });
  }
  expect(command("ช่วยเลือกให้")).toBeNull();
  expect(
    command("จัดตารางเรียนเทอมนี้ คอมโปร 1, 01219116 หมู่ 1"),
  ).toMatchObject({ kind: "plan", arg: "คอมโปร 1, 01219116 หมู่ 1" });
  expect(command("อยากลงคอมโปร 1 ครับ", pending).arg).toBe("คอมโปร 1");
  expect(command("ยกเลิก", pending).kind).toBe("cancel");
  expect(command("ดูตาราง", pending).kind).toBe("list");
});

it("separates requests for the saved timetable from course times, planning and changes", () => {
  const pending = { kind: "collect", action: "plan" };
  for (const q of [
    "ขอดูตารางหน่อย ตอนนี้มีวิชาอะไรแล้วบ้าง",
    "ขอดูตารางเรียนของผมหน่อยครับ",
    "ช่วยเปิดตารางให้หน่อย ตอนนี้ลงวิชาอะไรไปแล้วบ้าง",
    "ตอนนี้ในตารางมีอะไรบ้าง",
    "ตอนนี้เราลงวิชาอะไรไว้บ้าง",
    "Show me my current schedule please",
  ]) {
    expect(command(q, pending), q).toEqual({ kind: "list" });
  }
  for (const q of [
    "ขอดูตารางเรียนของวิชาภาษาญี่ปุ่น",
    "ช่วยจัดตารางเรียนเทอมนี้หน่อย",
    "อยากเรียนเขียนเกม มีวันไหนบ้าง",
    "ขอดูตารางแล้วเพิ่มวิชา 01219114",
    "หาวิชา GE ที่ไม่ชนตาราง",
    "ตอนนี้มีวิชาอะไรให้ลงบ้าง",
  ])
    expect(command(q)?.kind, q).not.toBe("list");
});
