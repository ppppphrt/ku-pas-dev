import { afterEach, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "../context/LanguageContext";
import DegreePlanPage from "../pages/DegreePlanPage";
import { api } from "../services/courseApi";
import {
  assessCourse,
  curriculumProgressAnswer,
  freeWindows,
  planAvailability,
  resolvePlanCourse,
} from "../utils/degreePlan";

import { simulateSetbacks } from "../utils/degreeScenarios";

vi.mock("../hooks/useTimetable", () => ({
  useTimetable: () => ({ ready: true, catalogItems: [] }),
}));

const key = "synthetic-degree-access-code-0000000001";
const preCode = "01001241-64";
const targetCode = "01005101-67";
const period = { academic_year: 2568, semester: 2 };
const slot = (day, start, end) => ({ day, start, end });
const section = (id, ...time_slots) => ({
  section_id: id,
  section_code: id,
  time_slots,
  schedule_complete: true,
});
const pre = {
  code: preCode,
  name: "Companion course",
  name_en: "Computer Programming I",
  grade: "F",
  state: "failed",
  credits: 3,
  plan_periods: [{ class_year: 1, semester: 1 }],
  requirements: [],
  sections: [section("1", slot("Thu", "08:00", "10:00"))],
};
const target = {
  code: targetCode,
  name: "Target course",
  grade: null,
  state: "pending",
  credits: 3,
  plan_periods: [{ class_year: 2, semester: 1 }],
  requirements: [
    { code: preCode, name: pre.name, type: "pre", status: "approval" },
  ],
  sections: [
    section("2", slot("Thu", "09:00", "11:00")),
    section("3", slot("Thu", "10:00", "12:00"), slot("Fri", "09:00", "10:00")),
    section("4", slot("Tue", "13:00", "15:00")),
  ],
};
const report = {
  period,
  sample: false,
  program: "Synthetic program",
  earned: 3,
  remaining: 6,
  review_codes: [],
  groups: [
    {
      id: "1",
      name: "Program courses",
      earned: 3,
      required: 9,
      remaining: 6,
      children: [],
    },
  ],
  courses: [pre, target],
  enrolled: [
    {
      subject_code: "01000000-67",
      subject_name: "Registered course",
      enroll_status: "A",
      schedules: ["Fr 09:00-10:00"],
    },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

it("answers GE completion from its own credits and lists the incomplete GE subgroups", () => {
  const ge = {
    id: "1",
    name: "ศึกษาทั่วไป (GE)",
    earned: 12,
    required: 30,
    remaining: 18,
    children: [{ id: "1.1", name: "อยู่ดีมีสุข", earned: 1, required: 7, remaining: 6 }],
  };
  const answer = curriculumProgressAnswer(
    "ตอนนี้ gened ของเราครบตามหลักสูตรแล้วหรือยัง",
    { ...report, sample: true, groups: [ge, { ...report.groups[0], id: "2" }] },
    (th) => th,
  );
  expect(answer).toContain("อ้างอิงข้อมูลตัวอย่าง");
  expect(answer).toContain("GE ยังไม่ครบ");
  expect(answer).toContain("12/30 หน่วยกิต");
  expect(answer).toContain("อยู่ดีมีสุข · ขาด 6 หน่วยกิต");
  expect(answer).not.toContain("Program courses");
});

it("checks every meeting and both courses, and leaves unknown occupied times unresolved", () => {
  const availability = planAvailability(report, []);
  const result = assessCourse(target, report, availability);
  expect(result.status).toBe("approval");
  expect(
    result.options.map((option) =>
      option.map(({ section }) => section.section_code),
    ),
  ).toEqual([["4", "1"]]);
  expect(
    assessCourse(
      { ...target, sections: target.sections.slice(0, 2) },
      report,
      availability,
    ).status,
  ).toBe("conflict");
  expect(
    assessCourse(target, report, { ...availability, complete: false }).status,
  ).toBe("review");
  expect(
    freeWindows(availability.slots).find(({ day }) => day === "Fri").windows,
  ).toEqual([
    ["08:00", "09:00"],
    ["10:00", "18:00"],
  ]);
});

it("loads a private report and answers follow-ups without forwarding or storing grade data", async () => {
  localStorage.setItem("ku-language", "th");
  const post = vi.spyOn(api, "post").mockResolvedValue({ data: report });
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <MemoryRouter>
        <DegreePlanPage />
      </MemoryRouter>
    </LanguageProvider>,
  );
  const year = screen.getByLabelText("ปีการศึกษา (พ.ศ.)");
  await user.clear(year);
  await user.type(year, "2568");
  await user.selectOptions(
    screen.getByLabelText("ภาคเรียนที่ต้องการวางแผน"),
    "2",
  );
  const codeBox = screen.getByLabelText("รหัสส่วนตัวสำหรับดูผลการเรียน");
  await user.type(codeBox, key);
  await user.click(screen.getByRole("button", { name: "ดึงผลการเรียน" }));
  expect(await screen.findByText("Synthetic program")).toBeInTheDocument();
  const graph = within(
    screen.getByRole("figure", { name: "กราฟความสัมพันธ์รายวิชา" }),
  );
  const picker = screen.getByLabelText("เลือกรายวิชาในแผน");
  expect(picker).toHaveValue(targetCode);
  await user.click(
    graph.getByRole("button", { name: `${preCode} Companion course` }),
  );
  expect(picker).toHaveValue(preCode);
  await user.click(
    graph.getByRole("button", { name: `${targetCode} Target course` }),
  );
  expect(picker).toHaveValue(targetCode);
  expect(codeBox).toHaveValue("");
  expect(post).toHaveBeenCalledWith(
    "/degree-plan/report",
    period,
    expect.objectContaining({ headers: { "X-Enrollment-Key": key } }),
  );
  await user.click(screen.getByRole("button", { name: "เหลือกี่หน่วยกิต" }));
  await user.type(screen.getByRole("textbox"), `${targetCode} ลงได้ไหม{enter}`);
  await user.type(screen.getByRole("textbox"), "แล้ววิชานี้ติดอะไร{enter}");
  const chat = within(screen.getByRole("log"));
  expect(chat.getByText(/นับได้ 3 หน่วยกิต/)).toBeInTheDocument();
  expect(chat.getByText(/ต้องขออนุมัติอาจารย์ก่อนลงทะเบียน/)).toHaveTextContent(
    "หมู่ 4",
  );
  expect(chat.getByText(/ยังไม่มีผลผ่าน/)).toHaveTextContent(preCode);
  expect(post).toHaveBeenCalledTimes(1);
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(
    /Companion course|synthetic-degree-access/,
  );
  await user.click(screen.getByRole("button", { name: "ล้างรายงาน" }));
  expect(screen.queryByRole("log")).not.toBeInTheDocument();
});

it("traces F and W through direct and indirect requirements without looping", () => {
  const later = {
    ...target,
    code: "01001348-64",
    requirements: [{ code: target.code, type: "pre", status: "blocked" }],
  };
  const coreq = {
    ...target,
    code: "01001251-64",
    requirements: [{ code: pre.code, type: "co", status: "concurrent" }],
  };
  const passed = { ...target, code: "01001317-67", state: "passed" };
  const cycle = {
    ...pre,
    requirements: [{ code: later.code, type: "co", status: "concurrent" }],
  };
  const courses = [cycle, target, later, coreq, passed];
  for (const [grade, direct] of [
    ["F", "approval"],
    ["W", "mustPass"],
  ]) {
    const result = simulateSetbacks(courses, { [pre.code]: grade });
    const byCode = Object.fromEntries(
      result.map(({ course, reasons }) => [course.code, reasons[0]]),
    );
    expect(byCode).toEqual({
      [target.code]: { source: pre.code, via: pre.code, grade, kind: direct },
      [later.code]: {
        source: pre.code,
        via: target.code,
        grade,
        kind: "downstream",
      },
      [coreq.code]: {
        source: pre.code,
        via: pre.code,
        grade,
        kind: "concurrent",
      },
    });
  }
  const affectedByTwo = simulateSetbacks(courses, {
    [pre.code]: "F",
    [target.code]: "W",
  });
  expect(
    affectedByTwo
      .find(({ course }) => course.code === later.code)
      .reasons.map(({ kind }) => kind),
  ).toEqual(["downstream", "mustPass"]);
});

it("shows recommended semesters and shares the chat scenario with the on-page simulation", async () => {
  localStorage.setItem("ku-language", "th");
  const post = vi
    .spyOn(api, "post")
    .mockResolvedValue({ data: { ...report, sample: true } });
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <MemoryRouter>
        <DegreePlanPage />
      </MemoryRouter>
    </LanguageProvider>,
  );
  await user.click(screen.getByRole("button", { name: "ดูกราฟตัวอย่าง" }));
  const timeline = within(
    await screen.findByRole("region", { name: "แผนหลักสูตรตามปีและภาคเรียน" }),
  );
  await user.click(timeline.getByText("ปี 2 · ภาคต้น · 1 วิชา"));
  expect(timeline.getByRole("link", { name: /Target course/ })).toBeVisible();
  await user.type(
    screen.getByRole("textbox"),
    "ถ้าถอนวิชาโปรแกรมมิ่ง ๑ จะกระทบอะไร{enter}",
  );
  const scenario = within(
    screen.getByRole("region", { name: "จำลองผลกระทบถ้าได้ F หรือถอน" }),
  );
  expect(
    scenario.getByText(/ต้องกลับไปเรียนวิชาบังคับก่อนให้ผ่าน/),
  ).toBeVisible();
  expect(
    within(screen.getByRole("log")).getByText(/กรณีสมมติ.*= W/),
  ).toHaveTextContent(targetCode);
  expect(
    within(screen.getByRole("figure")).getByText("เคยได้ F"),
  ).toBeVisible();
  await user.click(scenario.getByRole("button", { name: "ล้างกรณีสมมติ" }));
  expect(
    scenario.queryByText(/รายวิชาที่อาจได้รับผลกระทบ/),
  ).not.toBeInTheDocument();
  expect(post).toHaveBeenCalledTimes(1);
});

it("resolves names, Roman numerals, Thai digits and lab titles without guessing unqualified names", () => {
  const lecture = {
    code: "01219114",
    name: "การโปรแกรมคอมพิวเตอร์ I",
    name_en: "Computer Programming I",
  };
  const second = {
    code: "01219116",
    name: "การโปรแกรมคอมพิวเตอร์ II",
    name_en: "Computer Programming II",
  };
  const lab = {
    code: "01219117",
    name: "ปฏิบัติการการโปรแกรมคอมพิวเตอร์ II",
    name_en: "Computer Programming Laboratory II",
  };
  const list = [lecture, second, lab];
  for (const name of [
    "โปรแกรมมิ่ง 1",
    "โปรแกรมมิง ๑",
    "โปรแกรมมิ่งหนึ่ง",
    "เขียนโปรแกรม I",
    "Prog 1",
    "01219114",
  ]) {
    expect(resolvePlanCourse(`ถ้าถอน ${name} จะกระทบอะไร`, list).course).toBe(
      lecture,
    );
  }
  expect(resolvePlanCourse("ถอน Computer Programming II", list).course).toBe(
    second,
  );
  for (const title of [
    "แล็บโปรแกรมมิ่ง 2",
    "โปรแกรมมิ่งแล็บ II",
    "Programming 2 lab",
  ]) {
    expect(resolvePlanCourse(title, list).course).toBe(lab);
  }
  expect(
    resolvePlanCourse("ถ้าถอนโปรแกรมมิ่ง จะกระทบอะไร", list, lecture.code)
      .candidates,
  ).toEqual([lecture, second]);
  expect(resolvePlanCourse("โปรแกรมมิ่ง 11", list).course).toBeNull();
  expect(resolvePlanCourse("วิชานี้", list, second.code).course).toBe(second);
});
