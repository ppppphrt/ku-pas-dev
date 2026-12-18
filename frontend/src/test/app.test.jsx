import { beforeAll, afterAll, beforeEach, afterEach, expect, it } from "vitest";
import {
  render,
  screen,
  waitFor,
  within,
  cleanup,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import App from "../App";

const root = "http://127.0.0.1:8000";
function course(code, name, start) {
  return {
    subject_code: code,
    subject_name_en: name,
    subject_name_th: "วิชาทดสอบ",
    subject_desc_en: "Course description",
    credits: 3,
    faculty: "Science",
    sections: [
      {
        section_id: "s" + code,
        section_code: "1",
        faculty: "Science",
        campus: "Bangkhen",
        schedule_complete: true,
        time_slots: [{ day: "Mon", start, end: "11:00" }],
      },
    ],
  };
}
const courses = [
  course("001", "Programming", "09:00"),
  course("002", "Calculus", "10:00"),
];
const server = setupServer(
  http.get(`${root}/metadata`, () =>
    HttpResponse.json({
      dataset_version: "test",
      faculties: ["Science"],
      semantic_ready: true,
      min_credits: 9,
      max_credits: 22,
      data_source: "Test snapshot",
    }),
  ),
  http.get(`${root}/courses`, () =>
    HttpResponse.json({ courses, total_courses: 2, has_more: false }),
  ),
  http.get(`${root}/courses/:code`, ({ params }) =>
    HttpResponse.json(courses.find((c) => c.subject_code === params.code)),
  ),
  http.get(`${root}/keyword-search`, ({ request }) => {
    const q = new URL(request.url).searchParams.get("q");
    const results = courses.filter((c) =>
      c.subject_name_en.toLowerCase().includes(q.toLowerCase()),
    );
    return HttpResponse.json({
      results,
      total_results: results.length,
      has_more: false,
    });
  }),
  http.post(`${root}/timetable/validate`, async ({ request }) => {
    const { items } = await request.json();
    const selected = items.map((ref) => {
      const c = courses.find((c) => c.subject_code === ref.subject_code);
      return { course: c, section: c.sections[0] };
    });
    return HttpResponse.json({
      items: selected,
      conflicts:
        selected.length > 1
          ? [
              {
                first: items[0],
                second: items[1],
                day: "Mon",
                start: "10:00",
                end: "11:00",
              },
            ]
          : [],
      total_credits: selected.length * 3,
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());
afterEach(() => server.resetHandlers());
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/courses");
});

async function openCourse(user, name) {
  await user.click(await screen.findByRole("link", { name, exact: true }));
  await user.click(await screen.findByRole("radio"));
  const add = screen.getByRole("button", { name: "Add selected section" });
  await waitFor(() => expect(add).toBeEnabled());
  await user.click(add);
}

it("adds, restores, blocks a conflict, removes, and clears with confirmation", async () => {
  const user = userEvent.setup();
  render(<App />);
  await openCourse(user, "Programming");
  await screen.findByText("Section added to your timetable.");
  expect(
    JSON.parse(localStorage.getItem("ku-timetable-v2")).items,
  ).toHaveLength(1);
  await user.click(screen.getByRole("link", { name: "View timetable" }));
  expect(await screen.findByText("1 courses")).toBeInTheDocument();
  expect(
    screen.getByText("3 credits", { selector: "strong" }),
  ).toBeInTheDocument();
  cleanup();
  render(<App />);
  await screen.findByText("1 courses");
  await user.click(
    within(screen.getByRole("navigation")).getByRole("link", {
      name: "Course Discovery",
      exact: true,
    }),
  );
  await openCourse(user, "Calculus");
  const conflict = await screen.findByRole("dialog", {
    name: "Timetable conflict",
  });
  expect(within(conflict).getByText(/001.*002/)).toBeInTheDocument();
  expect(
    JSON.parse(localStorage.getItem("ku-timetable-v2")).items,
  ).toHaveLength(1);
  await user.click(within(conflict).getByRole("button", { name: "Close" }));
  await user.click(
    screen.getByRole("link", { name: "Timetable Planner", exact: true }),
  );
  await user.click(screen.getByRole("button", { name: "Remove 001" }));
  await screen.findByText("0 courses");
  await user.click(
    within(screen.getByRole("navigation")).getByRole("link", {
      name: "Course Discovery",
      exact: true,
    }),
  );
  await openCourse(user, "Programming");
  await screen.findByText("Section added to your timetable.");
  await user.click(screen.getByRole("link", { name: "View timetable" }));
  await user.click(
    screen.getByRole("button", { name: "Clear timetable", exact: true }),
  );
  expect(
    JSON.parse(localStorage.getItem("ku-timetable-v2")).items,
  ).toHaveLength(1);
  const dialog = screen.getByRole("dialog", { name: "Clear timetable?" });
  await user.click(
    within(dialog).getByRole("button", { name: "Clear all sections" }),
  );
  await screen.findByText("0 courses");
  expect(
    JSON.parse(localStorage.getItem("ku-timetable-v2")).items,
  ).toHaveLength(0);
});

it("disables blank search, searches, applies URL filters and resets them", async () => {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("link", { name: "Programming", exact: true });
  expect(screen.getByRole("button", { name: "Search courses" })).toBeDisabled();
  await user.type(
    screen.getByRole("textbox", { name: "Course search" }),
    "Programming",
  );
  await user.click(screen.getByRole("button", { name: "Search courses" }));
  await screen.findByText(/1 courses ·/);
  await user.selectOptions(screen.getByLabelText("Faculty"), "Science");
  await user.click(screen.getByLabelText("Mon", { exact: true }));
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  await waitFor(() =>
    expect(window.location.search).toContain("faculty=Science"),
  );
  expect(window.location.search).toContain("days=Mon");
  await user.click(screen.getByRole("button", { name: "Reset filters" }));
  await waitFor(() => expect(window.location.search).not.toContain("faculty"));
  expect(window.location.search).toContain("q=Programming");
});

it("shows network errors and supports retry", async () => {
  server.use(
    http.get(
      `${root}/courses`,
      () =>
        HttpResponse.json(
          { error: { message: "Catalog temporarily unavailable" } },
          { status: 503 },
        ),
      { once: true },
    ),
  );
  const user = userEvent.setup();
  render(<App />);
  await screen.findByText("Catalog temporarily unavailable");
  await user.click(screen.getByRole("button", { name: "Retry", exact: true }));
  await screen.findByRole("link", { name: "Programming", exact: true });
});

it("allows explicit recovery from damaged saved data", async () => {
  localStorage.setItem("ku-timetable-v2", "{broken");
  window.history.replaceState({}, "", "/timetable");
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("button", { name: "Clear timetable", exact: true });
  await waitFor(() =>
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0),
  );
  await user.click(
    screen.getByRole("button", { name: "Clear timetable", exact: true }),
  );
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Clear all sections",
    }),
  );
  await waitFor(() => expect(screen.queryAllByRole("alert")).toHaveLength(0));
  expect(JSON.parse(localStorage.getItem("ku-timetable-v2")).items).toEqual([]);
});

it("chats with context, labels mocks and shares the existing timetable", async () => {
  localStorage.setItem("ku-language", "th");
  const requests = [];
  server.use(
    http.post(`${root}/chat`, async ({ request }) => {
      const body = await request.json();
      requests.push(body);
      return HttpResponse.json({
        state: {
          ...body.state,
          interest: "ภาษา",
          days: body.message.includes("ศุกร์") ? ["Fri"] : [],
        },
        engine: "local-rules",
        total_results: 1124,
        message: "พบวิชาทดลอง",
        notice: "ข้อมูลจำลอง ยังยืนยันสิทธิ์ไม่ได้",
        sources: {
          catalog: {
            source_url: "https://kudrive.ku.ac.th",
            updated_at: "2026-10-24",
          },
          ge: { source_url: "demo://test", updated_at: "2026-10-24" },
        },
        results: [
          {
            course: courses[0],
            classification: {
              groups: ["ภาษากับการสื่อสาร"],
              competencies: [1],
              status: "mock",
            },
            sections: [
              {
                section: courses[0].sections[0],
                offering: {
                  offered: true,
                  remaining: 2,
                  programs: ["regular"],
                  status: "mock",
                  eligibility_note: "ข้อมูลจำลอง",
                },
                eligibility: "unknown",
                can_plan: true,
              },
            ],
          },
        ],
      });
    }),
  );
  window.history.replaceState({}, "", "/chat");
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "หาวิชาที่ตรงใจ" }),
    ).toBeEnabled(),
  );
  await user.type(input, "สนใจภาษา");
  await user.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
  const resultsHeading = await screen.findByRole("heading", {
    name: "รายวิชาที่แนะนำ",
  });
  expect(screen.queryByText(/1124|1,124/)).not.toBeInTheDocument();
  expect(input).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "ดูผลลัพธ์" }));
  expect(resultsHeading).toHaveFocus();
  expect(screen.getByText("GE จำลอง")).toBeInTheDocument();
  expect(screen.getByText(/โหมดค้นหาตามกฎ/)).toBeInTheDocument();
  await user.type(input, "เฉพาะวันศุกร์");
  await user.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(requests[1].state.interest).toBe("ภาษา");
  expect(requests[1].language).toBe("th");
  expect(requests[1].history).toEqual([
    { role: "user", content: "สนใจภาษา" },
    { role: "assistant", content: "พบวิชาทดลอง" },
  ]);
  await user.click(screen.getByText(/ดูหมู่และเวลาเรียน/));
  await user.click(screen.getByRole("button", { name: "เพิ่มหมู่นี้ลงตาราง" }));
  await screen.findByText(/เพิ่ม 001 หมู่ 1 ลงตารางแล้ว/);
  expect(
    screen.getByRole("figure", { name: "ตารางเรียนรายสัปดาห์" }),
  ).toHaveTextContent("1 วิชา · 3 หน่วยกิต");
  const count = requests.length;
  await user.type(input, "ขอดูตารางหน่อย ตอนนี้มีวิชาอะไรแล้วบ้าง{enter}");
  await screen.findByText("นี่คือตารางเรียนตอนนี้ครับ");
  const charts = screen.getAllByRole("figure", {
    name: "ตารางเรียนรายสัปดาห์",
  });
  expect(charts).toHaveLength(2);
  expect(charts[1]).toHaveTextContent("วิชาทดสอบ");
  expect(charts[1]).toHaveTextContent("09:00–11:00");
  expect(requests).toHaveLength(count);
  expect(
    JSON.parse(localStorage.getItem("ku-timetable-v2")).items,
  ).toHaveLength(1);
  await user.click(screen.getByRole("link", { name: /ตารางของฉัน/ }));
  await screen.findByText("1 วิชา");
});

it("shows the typed question before the response arrives", async () => {
  localStorage.setItem("ku-language", "th");
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const requests = [];
  server.use(
    http.post(`${root}/chat`, async ({ request }) => {
      const body = await request.json();
      requests.push(body);
      await gate;
      return HttpResponse.json({
        state: body.state,
        engine: "llm-api",
        total_results: 0,
        message: "คำตอบทดสอบ",
        notice: "",
        results: [],
        sources: { catalog: {}, ge: {} },
      });
    }),
  );
  window.history.replaceState({}, "", "/chat");
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "หาวิชาที่ตรงใจ" }),
    ).toBeEnabled(),
  );
  const question = "อยากเรียนภาษาจีน ว่างเฉพาะวันอังคาร ศุกร์";
  await user.type(input, question);
  await user.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
  try {
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(
      within(screen.getByRole("log")).getByText(question),
    ).toBeInTheDocument();
    expect(input).toHaveValue("");
    expect(
      screen.getByText("กำลังอ่านคำถามและค้นหาวิชาที่ตรงกับเงื่อนไขของคุณ"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("เริ่มต้นจากคำถามเหล่านี้"),
    ).not.toBeInTheDocument();
    expect(requests[0].history).toEqual([]);
  } finally {
    release();
  }
  await screen.findByText("คำตอบทดสอบ");
  expect(screen.getAllByText(question)).toHaveLength(1);
});

it.each(["success", "failure"])(
  "shows results before AI finishes and handles AI %s",
  async (outcome) => {
    localStorage.setItem("ku-language", "th");
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    server.use(
      http.post(`${root}/chat`, async ({ request }) => {
        const body = await request.json();
        const common = {
          state: body.state,
          total_results: 1,
          notice: "",
          sources: { catalog: {}, ge: {} },
          results: [
            {
              course: courses[0],
              classification: {
                status: "unknown",
                groups: [],
                competencies: [],
              },
              sections: [],
            },
          ],
        };
        if (new URL(request.url).searchParams.get("quick") === "true")
          return HttpResponse.json({
            ...common,
            message: "ผลค้นหาพร้อมแล้ว",
            engine: "local-rules-fast",
            answer_pending: true,
          });
        await gate;
        return outcome === "success"
          ? HttpResponse.json({
              ...common,
              message: "คำอธิบายจาก AI",
              engine: "llm-api",
            })
          : HttpResponse.json(
              { error: { message: "AI explanation unavailable" } },
              { status: 503 },
            );
      }),
    );
    window.history.replaceState({}, "", "/chat");
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
    await user.type(input, "อยากเรียนภาษาจีน");
    const send = screen.getByRole("button", { name: "ส่งข้อความ" });
    await waitFor(() => expect(send).toBeEnabled());
    await user.click(send);
    try {
      await screen.findByText("ผลค้นหาพร้อมแล้ว กำลังเรียบเรียงคำอธิบายเพิ่มเติม");
      expect(screen.queryByText("ผลค้นหาพร้อมแล้ว")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "ดูผลลัพธ์" })).toBeEnabled();
      expect(input).toHaveValue("");
    } finally {
      release();
    }
    if (outcome === "success") {
      await screen.findByText("คำอธิบายจาก AI");
      expect(screen.queryByText("ผลค้นหาพร้อมแล้ว")).not.toBeInTheDocument();
    } else {
      await screen.findByText(/AI explanation unavailable/);
      expect(screen.getByText("ผลค้นหาพร้อมแล้ว")).toBeInTheDocument();
      expect(input).toHaveValue("");
    }
    expect(screen.getAllByText("อยากเรียนภาษาจีน")).toHaveLength(1);
    expect(input).toBeEnabled();
  },
);

it("keeps the chat draft after an API error so the user can retry", async () => {
  localStorage.setItem("ku-language", "th");
  const requests = [];
  server.use(
    http.post(`${root}/chat`, async ({ request }) => {
      const body = await request.json();
      requests.push(body);
      return requests.length === 1
        ? HttpResponse.json(
            { error: { message: "Chat unavailable" } },
            { status: 503 },
          )
        : HttpResponse.json({
            state: body.state,
            engine: "llm-api",
            total_results: 0,
            message: "ส่งอีกครั้งสำเร็จ",
            notice: "",
            results: [],
            sources: { catalog: {}, ge: {} },
          });
    }),
  );
  window.history.replaceState({}, "", "/chat");
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
  await user.type(input, "สนใจภาษา");
  const send = screen.getByRole("button", { name: "ส่งข้อความ" });
  await waitFor(() => expect(send).toBeEnabled());
  await user.click(send);
  await screen.findByText(/Chat unavailable/);
  expect(input).toHaveValue("สนใจภาษา");
  expect(send).toBeEnabled();
  await user.click(send);
  await screen.findByText("ส่งอีกครั้งสำเร็จ");
  expect(screen.getAllByText("สนใจภาษา")).toHaveLength(1);
  expect(requests[1].history).toEqual([]);
});

it("switches the entire interface without losing the draft or canonical filters", async () => {
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("link", { name: "Programming", exact: true });
  await user.type(
    screen.getByRole("textbox", { name: "Course search" }),
    "Programming",
  );
  await user.selectOptions(screen.getByLabelText("Faculty"), "Science");
  await user.click(screen.getByLabelText("Mon", { exact: true }));
  await user.click(screen.getByRole("button", { name: "ไทย", exact: true }));
  expect(
    screen.getByRole("heading", {
      name: /เทอมใหม่ในแบบคุณ.*เริ่มจากวิชาที่ชอบ/,
      level: 1,
    }),
  ).toBeInTheDocument();
  expect(document.documentElement.lang).toBe("th");
  expect(localStorage.getItem("ku-language")).toBe("th");
  expect(screen.getByLabelText("คณะ")).toHaveValue("Science");
  expect(
    screen.getByRole("checkbox", { name: "จันทร์", exact: true }),
  ).toBeChecked();
  expect(screen.getByRole("textbox", { name: "ค้นหารายวิชา" })).toHaveValue(
    "Programming",
  );
  await user.click(screen.getByRole("button", { name: "ใช้ตัวกรอง" }));
  await waitFor(() =>
    expect(window.location.search).toContain("faculty=Science"),
  );
  expect(window.location.search).toContain("days=Mon");
  await user.click(
    screen.getByRole("button", { name: "English", exact: true }),
  );
  expect(
    screen.getByRole("heading", {
      name: /Your next chapter.*Your kind of course/,
      level: 1,
    }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Faculty")).toHaveValue("Science");
  expect(document.documentElement.lang).toBe("en");
});

it("retains a saved timetable and language after remounting the app", async () => {
  const user = userEvent.setup();
  render(<App />);
  await openCourse(user, "Programming");
  await screen.findByText("Section added to your timetable.");
  await user.click(screen.getByRole("button", { name: "ไทย", exact: true }));
  expect(
    screen.getByRole("heading", { name: "วิชาทดสอบ", level: 1 }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "เพิ่มในตารางแล้ว" }),
  ).toBeDisabled();
  expect(screen.getByText("เพิ่มหมู่เรียนลงตารางแล้ว")).toBeInTheDocument();
  await user.click(
    screen.getByRole("link", { name: "จัดตารางเรียน", exact: true }),
  );
  expect(await screen.findByText("1 วิชา")).toBeInTheDocument();
  expect(
    screen.getByText("3 หน่วยกิต", { selector: "strong" }),
  ).toBeInTheDocument();
  expect(screen.getAllByText(/จันทร์/).length).toBeGreaterThan(0);
  cleanup();
  render(<App />);
  await screen.findByText("1 วิชา");
  expect(
    screen.getByRole("button", { name: "ไทย", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await user.click(
    screen.getByRole("button", { name: "English", exact: true }),
  );
  expect(screen.getByText("1 courses")).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Programming", exact: true }),
  ).toBeInTheDocument();
});

it("localizes chat controls while preserving the user's exact draft", async () => {
  window.history.replaceState({}, "", "/chat");
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByLabelText("Ask about GE courses");
  await user.type(input, "สนใจภาษา");
  expect(input).toHaveValue("สนใจภาษา");
  await user.click(screen.getByRole("button", { name: "Search preferences" }));
  await user.selectOptions(screen.getByLabelText("GE curriculum"), "64");
  await user.selectOptions(
    screen.getByLabelText("GE group"),
    "ภาษากับการสื่อสาร",
  );
  expect(
    screen.getByRole("option", { name: "Language and communication" }),
  ).toHaveValue("ภาษากับการสื่อสาร");
  await user.click(screen.getByRole("button", { name: "ไทย", exact: true }));
  expect(screen.getByLabelText("ถามเรื่องรายวิชา GE")).toHaveValue("สนใจภาษา");
  expect(screen.getByLabelText("กลุ่มสาระ")).toHaveValue("ภาษากับการสื่อสาร");
  await user.click(
    screen.getByRole("button", { name: "English", exact: true }),
  );
  expect(screen.getByLabelText("Ask about GE courses")).toHaveValue("สนใจภาษา");
});

it("opens chat on the homepage and keeps course discovery accessible", async () => {
  window.history.replaceState({}, "", "/");
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("log");
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  await user.click(
    within(screen.getByRole("navigation")).getByRole("link", {
      name: "Course Discovery",
      exact: true,
    }),
  );
  expect(window.location.pathname).toBe("/courses");
  await screen.findByRole("link", { name: "Programming", exact: true });
});

it("routes personal degree questions from general chat without calling course search", async () => {
  window.history.replaceState({}, "", "/");
  const requests = [];
  server.use(
    http.post(`${root}/chat`, () => {
      requests.push("chat");
      return HttpResponse.json({ message: "Unrelated answer" });
    }),
  );
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByRole("textbox", { name: "Ask about GE courses" });
  await user.type(input, "เหลืออีกกี่หน่วยกิตถึงจบ{enter}");
  const log = within(screen.getByRole("log"));
  await log.findByText(/can’t access your record/);
  await user.type(input,"ตอนนี้เราขาดวิชาอะไรอีกบ้าง ถึงจะยื่นจบได้{enter}");
  await user.type(input,"ตอนนี้ gened ของเราครบตามหลักสูตรแล้วหรือยัง{enter}");
  expect(log.getAllByText(/can’t access your record/)).toHaveLength(3);
  expect(requests).toEqual([]);
  expect(log.queryByRole("link")).toBeNull();
  expect(window.location.pathname).toBe("/");
});

it("answers SKE questions by informal course name in general chat", async () => {
  localStorage.setItem("ku-language", "th");
  window.history.replaceState({}, "", "/chat");
  const calls = [];
  server.use(
    http.post(`${root}/chat`, () => {
      calls.push("unrelated-search");
      return HttpResponse.json({ message: "Unrelated answer" });
    }),
    http.post(`${root}/degree-plan/demo`, async ({ request }) => {
      calls.push(new URL(request.url).searchParams.get("track"));
      expect(Object.keys(await request.json()).sort()).toEqual(["academic_year", "semester"]);
      return HttpResponse.json({
        sample_source: { track_th: "แผนสหกิจศึกษา" },
        courses: [
          { code: "01219114", name: "การโปรแกรมคอมพิวเตอร์ I", state: "failed", requirements: [] },
          { code: "01219116", name: "การโปรแกรมคอมพิวเตอร์ II", state: "pending",
            requirements: [{ code: "01219114", type: "pre", status: "approval" }] },
          { code: "01219115", name: "ปฏิบัติการการโปรแกรมคอมพิวเตอร์ I", state: "passed", requirements: [] },
          { code: "01219241", name: "กระบวนการพัฒนาซอฟต์แวร์เชิงเดี่ยว", state: "pending",
            requirements: [{ code: "01219116", type: "pre", status: "blocked" }] },
          { code: "01219366", name: "วิศวกรรมความรู้", name_en: "Knowledge Engineering", state: "pending", requirements: [] },
        ],
      });
    }),
  );
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByRole("textbox", { name: "ถามเรื่องรายวิชา GE" });
  await user.type(input, "ถ้าถอน วิชาโปรแกรมมิ่ง 1 จะกระทบอะไรมั้ย ต้องเรียนเพิ่มปีมั้ย{enter}");
  await user.type(input, "เดโม{enter}");
  const log = within(screen.getByRole("log"));
  const answer = await log.findByText(/เดโม SKE 2565/);
  expect(answer).toHaveTextContent("01219116");
  expect(answer).toHaveTextContent("01219241");
  expect(answer).toHaveTextContent("ยังสรุปไม่ได้ว่าต้องเรียนเพิ่มปี");
  await user.type(input, "แล้วต้องเรียนเพิ่มปีไหม{enter}");
  await waitFor(() => expect(log.getAllByText(/ยังสรุปไม่ได้ว่าต้องเรียนเพิ่มปี/)).toHaveLength(2));
  await user.type(input, "ถ้าถอนโปรแกรมมิ่ง จะกระทบอะไร{enter}");
  const options = await log.findByText(/หมายถึงวิชาไหนครับ/);
  expect(options).toHaveTextContent("การโปรแกรมคอมพิวเตอร์ I (01219114)");
  expect(options).toHaveTextContent("การโปรแกรมคอมพิวเตอร์ II (01219116)");
  expect(options).not.toHaveTextContent("01219115");
  await user.type(input, "โปรแกรมมิ่ง 2{enter}");
  expect(await log.findByText(/กรณีสมมติ 01219116 = W/)).toBeVisible();
  await user.type(input, "แล้วถ้าถอน ke ล่ะ ต้องเรียนเพิ่มปีมั้ย{enter}");
  expect(await log.findByText(/วิศวกรรมความรู้ \(01219366\)/)).toBeVisible();
  await user.type(input, "knowledge engineer อะ ถ้าถอนออกต้องเรียนเพิ่มอีกปีมั้ย{enter}");
  await waitFor(() => expect(log.getAllByText(/วิศวกรรมความรู้ \(01219366\)/)).toHaveLength(2));
  await user.type(input, "ถ้าถอน xyz จะกระทบอะไร{enter}");
  expect(await log.findByText(/ขอชื่อวิชาเต็ม ๆ ได้ไหมครับ/)).toBeVisible();
  await user.type(input, "วิศวกรรมความรู้{enter}");
  await waitFor(() => expect(log.getAllByText(/วิศวกรรมความรู้ \(01219366\)/)).toHaveLength(3));
  expect(calls).toEqual(["coop"]);
});

it.each(["Have a course in mind?", "Follow your interests"])(
  "keeps a standalone greeting conversational after choosing %s",
  async (starter) => {
    window.history.replaceState({}, "", "/chat");
    const requests = [];
    server.use(
      http.post(`${root}/chat`, async ({ request }) => {
        const body = await request.json();
        requests.push(body.message);
        return HttpResponse.json({
          state: body.state,
          message: "Hi! What would you like to study?",
          retrieval: "not-run",
          results: [],
          total_results: 0,
        });
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: starter }));
    await user.type(screen.getByRole("textbox", { name: "Ask about GE courses" }), "สวัสดี");
    await user.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByText("Hi! What would you like to study?");
    expect(requests).toEqual(["สวัสดี"]);
    expect(screen.queryByRole("region", { name: "Latest search results" })).not.toBeInTheDocument();
  },
);

it("shows catalog courses with unknown GE and asks about reversed times before showing results", async () => {
  localStorage.setItem("ku-language", "th");
  const requests = [];
  server.use(
    http.post(`${root}/chat`, async ({ request }) => {
      const body = await request.json();
      requests.push(body);
      const clarify = body.message.includes("16:00-09:00");
      return HttpResponse.json({
        state: clarify ? body.state : { ...body.state, interest: "ญี่ปุ่น" },
        engine: clarify ? "clarification" : "llm-api",
        needs_clarification: clarify,
        message: clarify
          ? "ช่วงเวลา 16:00–09:00 ต้องยืนยันเวลาสิ้นสุดก่อนครับ"
          : "พบภาษาญี่ปุ่นใน catalog แต่ยังไม่ยืนยัน GE",
        total_results: clarify ? 0 : 1,
        search_context: {
          scope: "catalog",
          interest: "ญี่ปุ่น",
          days: [],
          start_time: null,
          end_time: null,
        },
        notice: "ข้อมูล snapshot",
        sources: {
          catalog: {
            source_url: "https://kudrive.ku.ac.th",
            updated_at: "2026-10-24",
          },
          ge: { source_url: "demo://test", updated_at: "2026-10-24" },
        },
        results: clarify
          ? []
          : [
              {
                course: {
                  ...courses[0],
                  subject_name_th: "ภาษาญี่ปุ่นเบื้องต้น I",
                },
                classification: {
                  status: "unknown",
                  groups: [],
                  competencies: [],
                },
                sections: [],
              },
            ],
      });
    }),
  );
  window.history.replaceState({}, "", "/chat");
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "หาวิชาที่ตรงใจ" }),
    ).toBeEnabled(),
  );
  await user.type(input, "อยากเรียนภาษาญี่ปุ่น มีเปิดวันไหนบ้าง");
  await user.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
  await screen.findByText("ยังไม่ยืนยันว่าเป็น GE");
  expect(
    screen.getByRole("link", { name: "ภาษาญี่ปุ่นเบื้องต้น I" }),
  ).toBeInTheDocument();
  expect(screen.getByText(/คำค้นปัจจุบัน:/)).toHaveTextContent("ญี่ปุ่น");
  expect(screen.getByLabelText("เฉพาะวิชาที่รับรอง GE แล้ว")).not.toBeChecked();
  await user.type(input, "ว่างวันศุกร์ 16:00-09:00 มีวิชาไหนเปิดบ้าง");
  await user.click(screen.getByRole("button", { name: "ส่งข้อความ" }));
  await screen.findByText("ช่วงเวลา 16:00–09:00 ต้องยืนยันเวลาสิ้นสุดก่อนครับ");
  expect(
    screen.queryByRole("heading", { name: /ผลล่าสุด/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "ดูผลลัพธ์" }),
  ).not.toBeInTheDocument();
  expect(requests[1].state.interest).toBe("ญี่ปุ่น");
});

it.each([
  ["หาวิชาที่ตรงใจ", /บอกความสนใจมาได้เลย/, "ถ่ายรูป", "สนใจ ถ่ายรูป"],
  [
    "เก็บวิชา GE ให้ครบ",
    /กำลังเก็บ GE ตามหลักสูตรปีไหน/,
    "4",
    "สมรรถนะ 67 ด้าน 4",
  ],
  [
    "เก็บวิชา GE ให้ครบ",
    /กำลังเก็บ GE ตามหลักสูตรปีไหน/,
    "ทักษะการคิด",
    "ทักษะการคิด",
  ],
  [
    "หาวิชาในเวลาว่าง",
    /สะดวกเรียนวันไหน/,
    "ว่างวันพุธ 09:00-12:00",
    "ว่างวันพุธ 09:00-12:00",
  ],
  ["มีวิชาในใจแล้ว", /ส่งชื่อวิชา/, "01001317", "ค้นหา 01001317"],
])(
  "guides the student through %s before searching",
  async (choice, prompt, reply, query) => {
    localStorage.setItem("ku-language", "th");
    window.history.replaceState({}, "", "/chat");
    const requests = [];
    server.use(
      http.post(`${root}/chat`, async ({ request }) => {
        const body = await request.json();
        requests.push(body);
        return HttpResponse.json({
          state: body.state,
          total_results: 0,
          results: [],
          message: "คำตอบทดสอบ",
          notice: "",
          sources: { catalog: {}, ge: {} },
        });
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: choice }));
    expect(
      within(screen.getByRole("log")).getByText(prompt),
    ).toBeInTheDocument();
    expect(requests).toHaveLength(0);
    if (reply === "ทักษะการคิด") {
      const picker = screen.getByRole("group", { name: "สมรรถนะ 67" });
      expect(within(picker).getAllByRole("button")).toHaveLength(8);
      await user.click(
        within(picker).getByRole("button", { name: "ทักษะการคิด" }),
      );
      await screen.findByText("คำตอบทดสอบ");
      expect(requests[0].message).toBe(query);
      return;
    }
    const input = screen.getByLabelText("ถามเรื่องรายวิชา GE");
    expect(input).toHaveFocus();
    await user.type(input, reply);
    const send = screen.getByRole("button", { name: "ส่งข้อความ" });
    await waitFor(() => expect(send).toBeEnabled());
    await user.click(send);
    await screen.findByText("คำตอบทดสอบ");
    expect(requests[0].message).toBe(query);
    expect(requests[0].history.map(({ role }) => role)).toEqual([
      "user",
      "assistant",
    ]);
    expect(
      within(screen.getByRole("log")).getByText(reply),
    ).toBeInTheDocument();
  },
);

it("opens chat directly and keeps timetable and competency actions available", async () => {
  localStorage.setItem("ku-language", "en");
  window.history.replaceState({}, "", "/");
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByLabelText("Ask about GE courses")).toBeEnabled();
  expect(
    within(screen.getByRole("log")).getByText(
      "What would you like help with today?",
    ),
  ).toBeVisible();
  await user.click(
    screen.getByRole("button", { name: "Plan before registration" }),
  );
  expect(
    within(screen.getByRole("log")).getByText(/Which courses do you need/),
  ).toBeVisible();
  expect(
    screen.getByRole("textbox", { name: "Course name or code 1" }),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Back to choices" }));
  await user.click(
    screen.getByRole("button", { name: "Find GE using my timetable" }),
  );
  expect(
    within(screen.getByRole("log")).getByText(/saved timetable yet/),
  ).toBeVisible();
  expect(
    screen.queryByRole("link", { name: "My registered courses" }),
  ).not.toBeInTheDocument();
  expect(
    within(screen.getByRole("main")).getByRole("link", {
      name: "Timetable Planner",
      exact: true,
    }),
  ).toHaveAttribute("href", "/timetable?find-ge=1");
  await user.click(
    within(screen.getByRole("main")).getByRole("button", {
      name: "Start a new conversation",
    }),
  );
  await user.click(
    screen.getByRole("button", { name: "Browse GE by competency" }),
  );
  expect(
    within(screen.getByRole("group", { name: "Competencies 67" })).getAllByRole(
      "button",
    ),
  ).toHaveLength(8);
});

it("shows a required course without a schedule and blocks automatic arrangement", async () => {
  const code = "01219222-65";
  const unscheduled = {
    ...course(code, "Introduction to Computer Systems", "09:00"),
    campus: "บางเขน",
    sections: [],
  };
  server.use(
    http.get(`${root}/keyword-search`, () =>
      HttpResponse.json({ results: [unscheduled] }),
    ),
  );
  window.history.replaceState({}, "", "/");
  const user = userEvent.setup();
  render(<App />);
  await user.click(
    await screen.findByRole("button", { name: "Plan before registration" }),
  );
  await user.type(
    screen.getByRole("textbox", { name: "Course name or code 1" }),
    code,
  );
  await user.click(
    screen.getByRole("button", { name: "Find required courses" }),
  );
  expect(await screen.findByRole("combobox", { name: code })).toHaveValue(code);
  expect(screen.getByText(/Course found. This snapshot/)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Arrange required courses" }),
  ).toBeDisabled();
});

it.each([
  ["01219325-65 section 450", false],
  ["Software Development Security", true],
])("adds a registered course from chat: %s", async (input, chooseSection) => {
  const code = "01219325-65";
  const example = course(code, "Software Development Security", "09:00");
  const selectedSection = {
    ...example.sections[0],
    campus: "บางเขน",
    section_code: "450",
  };
  const registeredCourse = {
    ...example,
    campus: "บางเขน",
    sections: [
      selectedSection,
      { ...selectedSection, section_id: "other", section_code: "451" },
    ],
  };
  const queries = [];
  const writes = [];
  server.use(
    http.get(`${root}/keyword-search`, ({ request }) => {
      queries.push(new URL(request.url).searchParams.get("q"));
      return HttpResponse.json({
        results: [registeredCourse],
        has_more: false,
      });
    }),
    http.post(`${root}/timetable/validate`, async ({ request }) => {
      const { items } = await request.json();
      if (items.length) writes.push(items);
      return HttpResponse.json({
        items: items.map(() => ({
          course: registeredCourse,
          section: selectedSection,
        })),
        conflicts: [],
        total_credits: items.length * 3,
      });
    }),
  );
  window.history.replaceState({}, "", "/");
  const user = userEvent.setup();
  render(<App />);
  const start = await screen.findByRole("button", {
    name: "Find GE using my timetable",
  });
  await waitFor(() => expect(start).toBeEnabled());
  await user.click(start);
  await user.type(
    screen.getByRole("textbox", { name: "Course name or code 1" }),
    input,
  );
  await user.click(
    screen.getByRole("button", {
      name: "Find registered courses in the catalog",
    }),
  );
  if (chooseSection) {
    await screen.findByText(/Which section did you register for/);
    expect(writes).toHaveLength(0);
    const add = screen.getByRole("button", {
      name: "Add these courses to my timetable",
    });
    expect(add).toBeDisabled();
    await user.selectOptions(
      screen.getByRole("combobox", { name: /^Section$/ }),
      selectedSection.section_id,
    );
    await user.click(add);
  }
  expect(
    await within(screen.getByRole("log")).findByText(/Added to your timetable/),
  ).toHaveTextContent(code);
  expect(queries).toEqual([chooseSection ? input : code]);
  expect(writes).toEqual([
    [{ subject_code: code, section_id: selectedSection.section_id }],
  ]);
  expect(
    screen.getByRole("link", { name: "Use this timetable to find GE" }),
  ).toHaveAttribute("href", "/chat?ge=fit");
});

it("adds a box per course, focuses it, and searches the entries that remain", async () => {
  const queries = [];
  server.use(
    http.get(`${root}/keyword-search`, ({ request }) => {
      queries.push(new URL(request.url).searchParams.get("q"));
      return HttpResponse.json({ results: [] });
    }),
  );
  window.history.replaceState({}, "", "/");
  const user = userEvent.setup();
  render(<App />);
  await user.click(
    await screen.findByRole("button", { name: "Plan before registration" }),
  );
  const field = (number) =>
    screen.getByRole("textbox", { name: `Course name or code ${number}` });
  expect(field(1)).toHaveAttribute(
    "placeholder",
    expect.stringContaining("01219325-65"),
  );
  await user.type(field(1), "01219325-65{Enter}");
  expect(field(2)).toHaveFocus();
  expect(queries).toEqual([]);
  await user.paste("01219222-65\n01219497-65");
  expect(field(2)).toHaveValue("01219222-65");
  expect(field(3)).toHaveValue("01219497-65");
  await user.click(screen.getByRole("button", { name: "Remove course 2" }));
  expect(field(2)).toHaveFocus();
  expect(field(2)).toHaveValue("01219497-65");
  await user.click(screen.getByRole("button", { name: "Add another course" }));
  expect(field(3)).toHaveFocus();
  await user.click(
    screen.getByRole("button", { name: "Find required courses" }),
  );
  await waitFor(() =>
    expect(queries.sort()).toEqual(["01219325-65", "01219497-65"]),
  );
});

it("shows each matching course and its own schedule as a list in the reply", async () => {
  const results = courses.map((entry, index) => ({
    course: entry,
    classification: { status: "verified", groups: [], competencies: [] },
    sections: [
      {
        section: {
          ...entry.sections[0],
          time_slots: [
            { day: index === 0 ? "Tue" : "Fri", start: "09:00", end: "12:00" },
          ],
        },
      },
    ],
  }));
  server.use(
    http.post(`${root}/chat`, async ({ request }) => {
      const body = await request.json();
      return HttpResponse.json({
        state: body.state,
        message: "Found two matching courses.",
        total_results: 2,
        results,
        sources: { catalog: {}, ge: {} },
      });
    }),
  );
  window.history.replaceState({}, "", "/");
  const user = userEvent.setup();
  render(<App />);
  await user.type(
    await screen.findByRole("textbox", { name: "Ask about GE courses" }),
    "Find GE",
  );
  const send = screen.getByRole("button", { name: "Send message" });
  await waitFor(() => expect(send).toBeEnabled());
  await user.click(send);
  const list = await within(screen.getByRole("log")).findByRole("list", {
    name: "Matching courses",
  });
  const [programming, calculus] = within(list).getAllByRole("listitem");
  expect(within(programming).getByRole("link")).toHaveTextContent(
    "Programming (001)",
  );
  expect(within(programming).getByText("Tue 09:00–12:00")).toBeVisible();
  expect(within(calculus).getByRole("link")).toHaveTextContent(
    "Calculus (002)",
  );
  expect(within(calculus).getByText("Fri 09:00–12:00")).toBeVisible();
});

it("uses POST only for interest search and keeps the selected filters", async () => {
  const user = userEvent.setup();
  window.history.replaceState({}, "", "/courses?days=Mon&min_credits=3");
  let requestBody;
  server.use(
    http.post(`${root}/search`, async ({ request }) => {
      requestBody = await request.json();
      return HttpResponse.json({
        results: [{ ...courses[0], similarity_score: 0.87 }],
        total_results: 1,
        has_more: false,
      });
    }),
  );
  render(<App />);
  await user.click(
    await screen.findByRole("button", { name: "By learning interest" }),
  );
  const field = await screen.findByPlaceholderText(
    "Describe what you want to learn…",
  );
  await user.type(field, "I want to build an app");
  const submit = screen.getByRole("button", { name: "Search courses" });
  await waitFor(() => expect(submit).toBeEnabled());
  await user.click(submit);
  expect(await screen.findByText("87% similarity")).toBeInTheDocument();
  expect(requestBody).toMatchObject({
    query: "I want to build an app",
    days: ["Mon"],
    min_credits: "3",
    page: 1,
    top_n: 20,
  });
});

it("keeps keyword discovery accessible from an offline interest search link", async () => {
  window.history.replaceState({}, "", "/courses?mode=ask&q=Programming");
  server.use(
    http.get(`${root}/metadata`, () =>
      HttpResponse.json({
        dataset_version: "test",
        faculties: ["Science"],
        semantic_ready: false,
        min_credits: 9,
        max_credits: 22,
      }),
    ),
  );
  render(<App />);
  expect(
    await screen.findByText(
      "Interest search is unavailable. You can search by course code or name.",
    ),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("link", { name: "Programming" }),
  ).toBeInTheDocument();
});

it("warns when the demo is using a backup catalog", async () => {
  localStorage.setItem("ku-language", "th");
  server.use(
    http.get(`${root}/metadata`, () =>
      HttpResponse.json({
        dataset_version: "test",
        faculties: [],
        min_credits: 9,
        max_credits: 22,
        catalog_fallback: true,
      }),
    ),
  );
  window.history.replaceState({}, "", "/chat");
  render(<App />);
  expect(await screen.findByText(/ข้อมูลรายวิชาสำรอง/)).toBeInTheDocument();
});

it("keeps private questions and grades out of search and clears the connected plan", async () => {
  window.history.replaceState({}, "", "/");
  const calls = [],
    key = "test-only-synthetic-credential-123456789";
  let header;
  server.use(
    http.get(root + "/metadata", () =>
      HttpResponse.json({
        dataset_version: "test",
        faculties: [],
        max_credits: 22,
        min_credits: 9,
        enrollment_enabled: true,
      }),
    ),
    http.post(root + "/degree-plan/pilot", async ({ request }) => {
      const { student_code, consent, ...period } = await request.json();
      expect(student_code).toBe("6500000001");
      expect(consent).toBe(true);
      header = request.headers.get("X-Enrollment-Key");
      return HttpResponse.json({
        sample: false,
        period,
        enrolled: [],
        groups: [],
        courses: [
          {
            name: "การโปรแกรมคอมพิวเตอร์ I",
            code: "01219114",
            state: "in_progress",
            requirements: [],
          },
          {
            name: "Private course",
            code: "01219116",
            state: "pending",
            requirements: [
              { type: "pre", code: "01219114", status: "blocked" },
            ],
          },
          {
            name: "Confidential",
            code: "01219117",
            state: "passed",
            grade: "B+",
            requirements: [],
          },
        ],
      });
    }),
    http.post(root + "/chat", async ({ request }) => {
      const body = await request.json();
      calls.push(body);
      return HttpResponse.json({
        state: body.state,
        message: "search done",
        results: [],
      });
    }),
  );
  const user = userEvent.setup();
  render(<App />);
  const input = () =>
    screen.getByRole("textbox", { name: "Ask about GE courses" });
  await screen.findByRole("textbox", { name: "Ask about GE courses" });
  const original="ถ้า F คอมโปร 1 จะเกิดอะไรขึ้น ต้องเรียนเพิ่มอีกกี่ปี";
  await user.type(input(), original+"{enter}");
  await screen.findByText(/required course or an elective/);
  await user.type(input(),"วิชาบังคับครับ{enter}");
  await screen.findByText(/once a year/);
  await user.type(input(),"เปิดทุกเทอม{enter}");
  await screen.findByText(/dependent courses still fit/);
  await user.type(input(),"เทอม 2/2569{enter}");
  expect(await screen.findByLabelText("Semester")).toHaveValue("2");
  expect(screen.getByLabelText("Academic year (BE)")).toHaveValue(2569);
  await user.type(screen.getByLabelText("10-digit student ID"), "6500000001");
  await user.click(screen.getByRole("checkbox", { name: /Allow KU-PAS/ }));
  await user.type(screen.getByLabelText("Personal grade access code"), key);
  await user.click(screen.getByText("Use my plan"));
  await screen.findByText(/Private course/);
  expect(header).toBe(key);
  expect(screen.getAllByText(original)).toHaveLength(1);
  expect(screen.getByText(/01219114 = F/)).toBeVisible();
  await user.type(input(), "แล้วจะจบช้าไหม{enter}");
  await waitFor(() =>
    expect(screen.getAllByText(/Private course/)).toHaveLength(2),
  );
  expect(calls).toEqual([]);
  await user.type(input(), "สนใจศิลปะ{enter}");
  await screen.findByText("search done");
  expect(calls[0].history).toEqual([]);
  expect(calls[0].omit_course_bases).toContain("01219117");
  expect(JSON.stringify(calls)).not.toMatch(
    /6500000001|Private course|Confidential|B\+|test-only|คอมโปร|เปิดทุกเทอม|2\/2569/,
  );
  await user.click(screen.getByText("Clear private data"));
  expect(screen.queryByText(/Private course/)).toBeNull();
});
it("previews an addition through chat and allows cancellation", async () => {
  window.history.replaceState({}, "", "/chat");
  const row = course("01219114-65", "Computer Programming I", "09:00");
  row.campus = row.sections[0].campus = "บางเขน";
  server.use(
    http.get(root + "/keyword-search", () =>
      HttpResponse.json({ results: [row], has_more: false }),
    ),
    http.post(root + "/timetable/validate", async ({ request }) => {
      const { items } = await request.json();
      return HttpResponse.json({
        items: items.map(() => ({ course: row, section: row.sections[0] })),
        conflicts: [],
        total_credits: items.length * 3,
      });
    }),
  );
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByRole("textbox", {
    name: "Ask about GE courses",
  });
  await user.type(input, "เพิ่มวิชา 01219114 หมู่ 1{enter}");
  expect(await screen.findByText(/Type confirm/)).toHaveTextContent(
    "01219114-65",
  );
  await user.type(input, "ยกเลิก{enter}");
  await screen.findByText(/Cancelled/);
  expect(screen.queryByRole("figure", { name: "Weekly timetable" })).toBeNull();
  await user.type(input, "ดูตาราง{enter}");
  await screen.findByText(/Your timetable is empty. Type add course/);
  await user.type(input, "จัดตารางก่อนลงทะเบียน{enter}");
  await screen.findByText(/Send course names/);
  await user.type(input, "คอมโปร 1{enter}");
  await waitFor(() =>
    expect(screen.getAllByText(/Type confirm/)).toHaveLength(2),
  );
  await user.type(input, "ยืนยัน{enter}");
  await screen.findByText(/Updated your app timetable/);
  const savedWeek = screen.getByRole("figure", { name: "Weekly timetable" });
  expect(savedWeek).toHaveTextContent("1 course · 3 credits");
  await user.click(
    within(savedWeek).getByRole("button", {
      name: "Course codes, sections and times",
    }),
  );
  expect(savedWeek).toHaveTextContent("01219114-65 · Section 1");
  expect(savedWeek).toHaveTextContent("Mon 09:00–11:00");
  await user.type(input, "ดูตาราง{enter}");
  expect(
    screen.getAllByRole("figure", { name: "Weekly timetable" }),
  ).toHaveLength(2);
  expect(
    JSON.parse(localStorage.getItem("ku-timetable-v2")).items,
  ).toHaveLength(1);
  await user.type(input, "ลบวิชา คอม 1{enter}");
  await screen.findByText(/Remove 01219114/);
  await user.type(input, "ยืนยัน{enter}");
  await screen.findByText("Your timetable is now empty.");
  expect(savedWeek).toHaveTextContent("Computer Programming I");
  expect(savedWeek).toHaveTextContent("1 course · 3 credits");
  await waitFor(() =>
    expect(
      JSON.parse(localStorage.getItem("ku-timetable-v2")).items,
    ).toHaveLength(0),
  );
});

it("turns a typed competency shortcut and number into a search", async () => {
  window.history.replaceState({}, "", "/");
  const calls = [];
  server.use(
    http.post(root + "/chat", async ({ request }) => {
      const body = await request.json();
      calls.push(body.message);
      return HttpResponse.json({
        state: body.state,
        message: "competency done",
        results: [],
      });
    }),
  );
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByRole("textbox", {
    name: "Ask about GE courses",
  });
  await user.type(input, "ดูวิชา GE ตามสมรรถนะ{enter}");
  await screen.findByText(/Type a competency number/);
  await user.type(input, "4{enter}");
  await screen.findByText("competency done");
  expect(calls).toEqual(["สมรรถนะ 67 ด้าน 4"]);
});

it("asks about courses before searching and lets a guest choose a plan or name courses", async () => {
  window.history.replaceState({}, "", "/");
  localStorage.setItem("ku-language", "th");
  const queries = [];
  const row = course("01219114-65", "Computer Programming I", "09:00");
  row.campus = row.sections[0].campus = "บางเขน";
  server.use(
    http.get(root + "/metadata", () =>
      HttpResponse.json({
        dataset_version: "test",
        faculties: [],
        grade_access_enabled: true,
        max_credits: 22,
      }),
    ),
    http.get(root + "/keyword-search", ({ request }) => {
      queries.push(new URL(request.url).searchParams.get("q"));
      return HttpResponse.json({ results: [row], has_more: false });
    }),
  );
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
  const say = async (text) => {
    await user.click(input);
    await user.paste(text);
    await user.keyboard("{Enter}");
  };
  await say("ช่วยจัดตารางเรียนเทอมนี้หน่อย");
  await screen.findByText(/ได้ครับ เทอมนี้มีวิชาที่อยากลง/);
  await say("ยังไม่มีครับ");
  await screen.findByText(/เช็กจากผลการเรียนเทอมไหน/);
  await say("ยกเลิก");
  await say("เทอมหน้าช่วยจัดตารางให้ที");
  await screen.findByText(/ได้ครับ เทอมหน้ามีวิชาที่อยากลง/);
  await say("มีครับ");
  await screen.findByText(/มีวิชาไหนบ้างครับ/);
  expect(queries).toEqual([]);
  await say("คอมโปร 1");
  expect(await screen.findByText(/พิมพ์ ยืนยัน/)).toHaveTextContent(
    "01219114-65",
  );
  expect(queries).toEqual(["Computer Programming I"]);
  expect(screen.queryByRole("figure")).toBeNull();
});

it("keeps a course's multiple times separate from the student's timetable", async () => {
  const queries = [];
  server.use(
    http.post(`${root}/chat`, async ({ request }) => {
      const body = await request.json();
      queries.push(body);
      if (queries.length === 2)
        return HttpResponse.json({ view_timetable: true, message: "ignore" });
      const section = courses[0].sections[0];
      return HttpResponse.json({
        state: { ...body.state, interest: "photography" },
        engine: "llm-api",
        show_course_times: true,
        total_results: 1,
        message: "There are two sections.",
        results: [
          {
            course: courses[0],
            classification: { status: "unknown", groups: [], competencies: [] },
            sections: [
              { section },
              {
                section: {
                  ...section,
                  section_id: "s2",
                  section_code: "2",
                  time_slots: [{ day: "Wed", start: "13:00", end: "15:00" }],
                },
              },
            ],
          },
        ],
      });
    }),
  );
  window.history.replaceState({}, "", "/chat");
  const user = userEvent.setup();
  render(<App />);
  const input = await screen.findByRole("textbox", {
    name: "Ask about GE courses",
  });
  await user.type(input, "When is the class?{enter}");
  const list = await screen.findByRole("list", { name: "Matching courses" });
  expect(list).toHaveTextContent("09:00–11:00");
  expect(list).toHaveTextContent("13:00–15:00");
  await user.type(input, "ขอดูตารางหน่อย ตอนนี้มีวิชาอะไรแล้วบ้าง{enter}");
  await screen.findByText(/Your timetable is empty/);
  expect(queries).toHaveLength(1);
  await user.type(input, "Remind me what I put in already{enter}");
  await waitFor(() =>
    expect(screen.getAllByText(/Your timetable is empty/)).toHaveLength(2),
  );
  expect(queries[1].history).toHaveLength(2);
  expect(screen.queryByText("ignore")).toBeNull();
  expect(screen.queryByRole("figure")).toBeNull();
});
