import { it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { api } from "../services/courseApi";
import { advise } from "../utils/adviser";
import { runCommand } from "../utils/chatActions";
import { planSelection } from "../utils/planSelection";

vi.mock("../services/courseApi", async (importOriginal) => ({
  ...(await importOriginal()),
  DEMO_MODE: true,
}));
const th = (a) => a;
const courses = ["Mon", "Wed", "Fri"].map((day, i) => ({
  name: ["วิชาทดสอบ ก", "วิชาทดสอบ ข", "วิชาทดสอบ ค"][i],
  code: "0123400" + i + "-65",
  state: "withdrawn",
  grade: "W",
  credits: 3,
  group: "1",
  requirements: [],
  sections: [
    {
      section_id: "s" + i,
      section_code: "01",
      campus: "บางเขน",
      schedule_complete: true,
      time_slots: [{ day, start: "09:00", end: "11:00" }],
    },
  ],
}));
const report = {
  sample: true,
  program: "Synthetic",
  period: { academic_year: 2569, semester: 1 },
  enrolled: [],
  groups: [{ id: "1", remaining: 12 }],
  courses,
};
const partial = {
  ...report,
  prerequisites_unavailable: true,
  requirements_incomplete: true,
};
const add =
  "ช่วยเพิ่มวิชาที่ยังไม่ผ่านและสามารถลงทะเบียนเรียนได้ในจัดตารางเรียนให้หน่อย";
const repeat = "แล้ววิชาที่ถอนแล้วยังไม่ผ่านสามารถลงในเทอมนี้ได้ไหม";
const pasted = courses
  .map((c) => "• " + c.name + " (" + c.code + ") · เคยถอน ยังไม่พบผลผ่าน")
  .join(" ");
const ask = (text, previous, plan = report, max = 22) =>
  advise(text, plan, [], previous, th, max);

it("treats past withdrawals as retakes and keeps numbered choices during an outage", () => {
  const result = ask(repeat, null, partial);
  expect(result.text).toMatch(/เคยถอน.*3 วิชา/);
  expect(result.text).toContain("09:00");
  expect(result.text).toContain("ยืนยันสิทธิ์ลงซ้ำไม่ได้");
  expect(result.text).not.toMatch(/ผลกระทบ|หมายถึงวิชาไหน/);
  const list = ask(pasted, result.scenario, partial);
  const all = ask("ทั้งสามวิชา", list.scenario, partial);
  expect(all.text).toContain("ทั้ง 3 วิชาจัดพร้อมกัน");
  expect(all.action).toBeUndefined();
  const first = ask("1", all.scenario, partial);
  const second = ask("2", first.scenario, partial);
  expect(first.text).toContain(courses[0].name);
  expect(second.text).toContain(courses[1].name);
  expect(second.text).not.toContain(courses[0].name);
  expect(ask("เพิ่มทั้งหมด", second.scenario, partial).action).toBeUndefined();
  expect(ask(add, null, partial).action).toBeUndefined();
});

it("previews only checked candidates and writes only after confirmation", async () => {
  const plan = {
    ...report,
    completed_bases: ["01234000"],
    courses: [
      ...courses,
      { ...courses[0], code: "01234333", state: "passed" },
      { ...courses[0], code: "01234444", state: "in_progress" },
    ],
  };
  const result = ask(add, null, plan);
  expect(result.action.kind).toBe("confirm");
  expect(result.action.plan.map((x) => x.course.subject_code)).toEqual(
    courses.slice(1).map((c) => c.code),
  );
  expect(JSON.stringify(result.action)).not.toMatch(/grade|withdrawn/);
  const table = { addPlan: vi.fn().mockResolvedValue(true) };
  await runCommand({ kind: "cancel" }, result.action, table, plan, th);
  expect(table.addPlan).not.toHaveBeenCalled();
  await runCommand({ kind: "confirm" }, result.action, table, plan, th);
  expect(table.addPlan).toHaveBeenCalledWith(result.action.plan);
});

it("honours list order and rejects mismatches, conflicts, blocked courses and excessive credits", () => {
  const first = ask(
    courses
      .map((c) => c.code)
      .reverse()
      .join(", "),
  );
  expect(ask("ข้อ ๑ และ ๓", first.scenario).scenario.selected).toEqual([0, 2]);
  expect(ask("ทั้ง 2 ตัว", first.scenario).text).toContain("ไม่ตรง");
  expect(ask("1", first.scenario).scenario.code).toBe(courses[2].code);
  expect(
    ask("เพิ่มทั้งสามวิชา", first.scenario, report, 6).action,
  ).toBeUndefined();
  const conflict = {
    ...report,
    courses: courses.map((c) => ({ ...c, sections: courses[0].sections })),
  };
  expect(ask(add, null, conflict).action).toBeUndefined();
  const blocked = {
    ...report,
    courses: courses.map((c) => ({
      ...c,
      requirements: [{ code: "01234999", status: "blocked", type: "pre" }],
    })),
  };
  expect(ask(add, null, blocked).action).toBeUndefined();
  expect(
    planSelection("ถ้าถอนวิชานี้แล้วจะจบช้าไหม", first.scenario),
  ).toBeNull();
  expect(planSelection("หาวิชาถ่ายรูปวันศุกร์", first.scenario)).toBeNull();
  expect(planSelection("2")).toBeNull();
});

it.each([partial, report])(
  "keeps list replies private and confirms checked plans (outage $prerequisites_unavailable)",
  async (data) => {
    window.history.replaceState({}, "", "/login");
    localStorage.setItem("ku-language", "th");
    const get = vi.spyOn(api, "get").mockResolvedValue({
      data: {
        dataset_version: "test",
        faculties: [],
        grade_access_enabled: true,
        max_credits: 22,
      },
    });
    const post = vi.spyOn(api, "post").mockImplementation(async (url, body) => {
      if (url === "/degree-plan/demo?track=coop") return { data };
      if (url === "/timetable/validate")
        return {
          data: {
            items: body.items.map(({ subject_code, section_id }) => ({
              course: { subject_code, subject_name_th: "ทดสอบ", credits: 3 },
              section: { section_id, time_slots: [] },
            })),
            conflicts: [],
          },
        };
      throw Error("unexpected route");
    });
    try {
      const user = userEvent.setup();
      render(<App />);
      await user.click(await screen.findByText("ลองแผนการเรียนด้วยเกรดสมมติ"));
      await user.selectOptions(await screen.findByLabelText("ภาคเรียน"), "1");
      await user.click(screen.getByText("ลองแชตด้วยแผนตัวอย่าง"));
      const box = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
      await user.type(box, "ช่วยจัดตารางเรียนเทอมนี้หน่อย{Enter}");
      await screen.findByText(/ได้ครับ เทอมนี้มีวิชาที่อยากลง/);
      await user.type(box, "ช่วยเลือกให้{Enter}");
      await screen.findByText(/ผมคัดจากหมวดที่ยังขาด/);
      expect(screen.queryByText(/พิมพ์ “ยืนยัน”/) !== null).toBe(
        !data.prerequisites_unavailable,
      );
      await user.type(box, "ยกเลิก{Enter}");
      await screen.findByText(/ยกเลิกแล้วครับ/);
      await user.type(box, "จัดตารางเรียน{Enter}");
      await user.type(box, "01234000, 01234001{Enter}");
      expect(
        screen
          .getAllByText(/อิงผลก่อนเทอม/)
          .at(-1)
          .textContent.includes("พิมพ์ “ยืนยัน”"),
      ).toBe(!data.prerequisites_unavailable);
      for (const question of [add, repeat, pasted, "ทั้งสามวิชา", "1", "2"]) {
        await user.click(box);
        await user.paste(question);
        await user.keyboard("{Enter}");
      }
      expect(screen.getAllByText(/อิงผลก่อนเทอม/)).toHaveLength(8);
      expect(screen.getAllByText(/อิงผลก่อนเทอม/).at(-1)).toHaveTextContent(
        courses[1].code,
      );
      if (!data.prerequisites_unavailable) {
        const saves = () =>
          post.mock.calls.filter(
            ([url, body]) => url === "/timetable/validate" && body.items.length,
          );
        for (const input of ["เพิ่มทั้งสามวิชา", "ยืนยัน"]) {
          expect(saves()).toHaveLength(0);
          await user.click(box);
          await user.paste(input);
          await user.keyboard("{Enter}");
        }
        await screen.findByText(/อัปเดตตารางในแอปแล้ว/);
        expect(saves()).toHaveLength(1);
        expect(saves()[0][1].items).toEqual(
          courses.map((c) => ({
            subject_code: c.code,
            section_id: c.sections[0].section_id,
          })),
        );
      }
      expect(get.mock.calls.every(([path]) => path === "/metadata")).toBe(true);
      expect(
        post.mock.calls.every(
          ([path]) =>
            path.startsWith("/degree-plan/demo") ||
            path === "/timetable/validate",
        ),
      ).toBe(true);
    } finally {
      get.mockRestore();
      post.mockRestore();
      sessionStorage.clear();
      localStorage.clear();
    }
  },
);

it("distinguishes missing data from timetable conflicts and omits circular self references", () => {
  const [a, b, c] = courses;
  const mutual = {
    ...report,
    courses: [
      { ...a, state: "passed", grade: "B" },
      {
        ...b,
        sections: [],
        requirements: [
          { status: "concurrent", type: "co", code: c.code, name: c.name },
        ],
      },
      {
        ...c,
        requirements: [
          { status: "concurrent", type: "co", code: b.code, name: b.name },
        ],
      },
    ],
  };
  const first = ask(pasted, null, mutual);
  expect(first.text).not.toContain("0 วิชา");
  const all = ask("ทั้งสามวิชา", first.scenario, mutual);
  expect(all.text).toContain("ข้อ 2, 3");
  expect(all.text).toContain("ข้อ 1 ผ่านแล้ว");
  expect(all.text).not.toMatch(/0 วิชา|เวลาชน/);
  const passed = ask("1", all.scenario, mutual);
  expect(passed.text).not.toContain("ก่อนลงจริง");
  const second = ask("2", passed.scenario, mutual);
  expect(second.text.split(b.name)).toHaveLength(2);
  expect(second.text).toContain(c.name);
  expect(second.action).toBeUndefined();
});

it("uses ordinal context for free-form edits, never shares the record or saves without confirmation", async () => {
  window.history.replaceState({}, "", "/login");
  localStorage.setItem("ku-language", "th");
  const get = vi.spyOn(api, "get").mockResolvedValue({
    data: {
      dataset_version: "test",
      faculties: [],
      planner_enabled: true,
      grade_access_enabled: true,
      max_credits: 22,
    },
  });
  const prompts = [],
    checks = [];
  const decisions = [
    { action: "ask", message: "ได้ครับ อยากเรียนอะไรดีครับ?" },
    { action: "suggest", message: "ลองดูชุดนี้ครับ" },
    { action: "select", indices: [1, 3] },
    { action: "select", indices: [1, 2] },
    { action: "adjust", limits: { avoid: ["Wed"] } },
    { action: "unavailable" },
  ];
  const post = vi.spyOn(api, "post").mockImplementation(async (url, body) => {
    if (url === "/degree-plan/demo?track=coop") return { data: report };
    if (url === "/chat/plan-scope") return { data: { action: "other" } };
    if (url === "/chat/planner") {
      prompts.push(body);
      return { data: { limits: {}, ...decisions.shift() } };
    }
    if (url === "/timetable/validate") {
      checks.push(body.items);
      return { data: { conflicts: [], items: [], credit_status: "Normal" } };
    }
    throw Error("unexpected route");
  });
  try {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByText("ลองแผนการเรียนด้วยเกรดสมมติ"));
    await user.selectOptions(await screen.findByLabelText("ภาคเรียน"), "1");
    await user.click(screen.getByText("ลองแชตด้วยแผนตัวอย่าง"));
    const box = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
    const say = async (q) => {
      await user.click(box);
      await user.paste(q);
      await user.keyboard("{Enter}");
    };
    await say("รบกวนจัดตารางเรียนให้เราที");
    await screen.findByText(/ได้ครับ อยากเรียนอะไรดีครับ/);
    await say("คิดให้ทีสิ");
    await screen.findByText(/ลองดูชุดนี้ครับ/);
    await say("ขอแค่ข้อ 1 กับ 3");
    await say("เปลี่ยนตัวหลังเป็นตัวที่เรียนวันพุธ");
    expect(prompts[3].selected).toEqual([1, 3]);
    expect(prompts[3].choices[1]).toEqual({ number: 2, days: ["Wed"] });
    expect(checks.at(-1).map((r) => r.subject_code)).toEqual(
      courses.slice(0, 2).map((c) => c.code),
    );
    expect(JSON.stringify(prompts)).not.toMatch(
      /012340|เกรด|grade|withdrawn|วิชาทดสอบ/,
    );
    await say("พุธติดซ้อมละครนะ");
    await screen.findByText(/อยากผ่อนเงื่อนไข/);
    await say("วันนั้นไม่ว่างเลย");
    expect(prompts.at(-1).limits.avoid).toEqual(["Wed"]);
    await screen.findByText(/ยังไม่แน่ใจว่าอยากปรับ/);
    expect(screen.queryByRole("figure")).toBeNull();
    expect(post.mock.calls.some(([path]) => path.startsWith("/chat?"))).toBe(
      false,
    );
    expect(localStorage.getItem("ku-timetable-v2")).toBeNull();
  } finally {
    get.mockRestore();
    post.mockRestore();
    sessionStorage.clear();
    localStorage.clear();
  }
});

it("recovers from a planner timeout without guessing a course or losing the pending list", async () => {
  const { plannerReply } = await import("../utils/plannerConversation");
  const mock = vi.spyOn(api, "post").mockImplementation(async (path) => {
    if (path === "/chat/planner")
      return {
        data: { action: "unavailable", failure: { reason: "timeout" } },
      };
    if (path === "/timetable/validate") return { data: { conflicts: [] } };
    throw Error("unexpected route");
  });
  try {
    const send = (text, last) =>
      plannerReply({
        text,
        language: "th",
        last,
        report,
        planned: [],
        l: th,
        table: { items: [], metadata: { max_credits: 22 } },
        required: true,
      });
    const start = await send("ขอให้ช่วยจัดตารางเทอมหน้าที");
    expect(start.text).toContain("AI ตอบไม่ทัน");
    expect(start.action).toBeUndefined();
    const choices = await send("ช่วยเลือกให้", start);
    expect(choices.scenario.list).toHaveLength(3);
    const failed = await send("ไม่เอาตัวที่เรียนไกล", choices);
    expect(failed.text).toContain("ยังเก็บรายการเดิม");
    expect(failed.action).toBeUndefined();
    const result = await send("1, 3", failed);
    expect(result.scenario.selected).toEqual([0, 2]);
    expect(result.action.kind).toBe("confirm");
    expect(
      mock.mock.calls.every(
        ([url]) => url === "/chat/planner" || url === "/timetable/validate",
      ),
    ).toBe(true);
  } finally {
    mock.mockRestore();
  }
});
