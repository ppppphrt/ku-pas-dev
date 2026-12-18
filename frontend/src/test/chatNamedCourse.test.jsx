import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import App from "../App";
import { command, runCommand } from "../utils/chatActions";

const root = "http://127.0.0.1:8000";
const th = (text) => text;

function course(code, title, english, sections = ["450"]) {
  return {
    subject_code: code,
    subject_name_th: title,
    subject_name_en: english,
    campus: "บางเขน",
    credits: 3,
    sections: sections.map((section) => ({
      section_id: code + section,
      section_code: section,
      campus: "บางเขน",
      schedule_complete: true,
      time_slots: [{ day: "Mon", start: "13:00", end: "16:00" }],
    })),
  };
}
const title = "การโปรแกรมคอมพิวเตอร์ I";
const lecture = course("01219114-65", title, "Computer Programming I");
const lab = course(
  "01219115-65",
  "ปฏิบัติการ" + title,
  "Computer Programming Laboratory I",
);
const math = course(
  "01417168-65",
  "คณิตศาสตร์วิศวกรรม II",
  "Engineering Mathematics II",
  ["1", "2"],
);
const rows = [
  course("01219114-60", title, "Computer Programming I", []),
  lecture,
  lab,
  course("01219116-65", title + "I", "Computer Programming II"),
  math,
];
const server = setupServer(
  http.get(root + "/metadata", () =>
    HttpResponse.json({
      dataset_version: "test",
      faculties: [],
      planner_enabled: true,
      max_credits: 22,
    }),
  ),
  http.get(root + "/keyword-search", ({ request }) => {
    const q = new URL(request.url).searchParams.get("q").toLowerCase();
    const results = rows.filter((c) =>
      [c.subject_code, c.subject_name_th, c.subject_name_en].some((s) =>
        s.toLowerCase().includes(q),
      ),
    );
    return HttpResponse.json({ results, has_more: false });
  }),
  http.post(root + "/timetable/validate", async ({ request }) => {
    const { items } = await request.json();
    return HttpResponse.json({
      items: items.map(({ subject_code, section_id }) => {
        const course = rows.find((c) => c.subject_code === subject_code);
        return {
          course,
          section: course.sections.find((s) => s.section_id === section_id),
        };
      }),
      conflicts: [],
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());
afterEach(() => {
  cleanup();
  server.resetHandlers();
  localStorage.clear();
});

it.each([
  "เพิ่มวิชา " + title,
  "เพิ่มวิชา 01219114",
  "ใส่วิชา คอมโปร 1 ลงในตาราง",
  "เพิ่มวิชา คอม ๑",
  "เพิ่มวิชา การโปรแกรมคอมพิวเตอร์ 1",
  "add course Computer Programming I",
])("previews the same lecture for %s", async (q) => {
  const result = await runCommand(command(q), null, { items: [] }, null, th);
  expect(result.action?.kind).toBe("confirm");
  expect(result.action.plan.map((r) => r.course.subject_code)).toEqual([
    "01219114-65",
  ]);
  expect(result.text).toContain("หมู่ 450 จันทร์ 13:00–16:00");
});

it("separates labs and lectures, asks for a section, and checks conflicts", async () => {
  const preview = async (query, items = []) =>
    runCommand(command("เพิ่มวิชา " + query), null, { items }, null, th);
  expect(
    (await preview(lab.subject_name_th)).action.plan[0].course.subject_code,
  ).toBe(lab.subject_code);
  expect((await preview(math.subject_name_th)).action.kind).toBe("choose");
  expect((await preview("คณิตศาสตร์วิศวกรรม 2")).action.kind).toBe("choose");
  const second = await preview(math.subject_name_th + " หมู่ 2");
  expect(second.action.plan[0].section.section_code).toBe("2");
  const conflict = await preview(title, second.action.plan);
  expect(conflict.action).toBeUndefined();
  expect(conflict.text).toContain("ชน");
});

it("does not let an enrollment explanation intercept edits, including a repeated name", async () => {
  const calls = [];
  server.use(
    http.post(root + "/chat/plan-scope", async ({ request }) => {
      const { message } = await request.json();
      calls.push(message);
      return HttpResponse.json(
        message === "หมายถึงใส่ลงในตาราง"
          ? { action: "add_request" }
          : { action: "enrollment" },
      );
    }),
  );
  localStorage.setItem("ku-language", "th");
  window.history.replaceState({}, "", "/");
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
  const send = async (msg) => {
    await user.click(input);
    await user.paste(msg);
    await user.keyboard("{Enter}");
  };
  await send("เพิ่มวิชา " + title);
  await screen.findByText(/พิมพ์ ยืนยัน/);
  expect(localStorage.getItem("ku-timetable-v2")).toBeNull();
  await send("ยกเลิก");
  await screen.findByText(/ยกเลิกแล้ว/);
  await send("หมายถึงใส่ลงในตาราง");
  await screen.findByText(/พิมพ์ชื่อหรือรหัสวิชา/);
  await send(title);
  await waitFor(() =>
    expect(screen.getAllByText(/พิมพ์ ยืนยัน/)).toHaveLength(2),
  );
  await send("ยืนยัน");
  await screen.findByText(/อัปเดตตารางในแอปแล้ว/);
  await send("ลงทะเบียนจริงแล้วไหม");
  await screen.findByText(/ไม่ได้ลงทะเบียนให้/);
  await send("เพิ่มวิชา " + title);
  expect(await screen.findByText(/มีวิชานี้ในตารางแล้ว/)).toHaveTextContent(
    "หมู่ 450 จันทร์ 13:00–16:00",
  );
  expect(calls).toEqual(["หมายถึงใส่ลงในตาราง", "ลงทะเบียนจริงแล้วไหม"]);
  expect(
    JSON.parse(localStorage.getItem("ku-timetable-v2")).items,
  ).toHaveLength(1);
}, 12000);
