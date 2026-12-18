import { expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import App from "../App";
import { scopeInput, resolveScope } from "../utils/planScope";

it("minimizes context and keeps private academic questions out of the model", async () => {
  const q = "ช่วยทวนแผนเรียน";
  const history = [
    { role: "assistant", results: [{ subject: "private" }] },
    { role: "user", text: "sensitive" },
    {
      role: "assistant",
      scope: "curriculum",
      text: "private grades",
      scenario: { list: [{}] },
    },
    {
      role: "assistant",
      showTimetable: true,
      text: "private classes",
      privatePlan: true,
    },
  ];
  expect(scopeInput(q, history)).toEqual({
    message: q,
    recent: ["timetable"],
  });
  for (const msg of [
    "ถ้าได้ F จะกระทบแผนเรียนไหม",
    "เกรดในแผนเรียน",
    "ช่วยทวนแผนเรียน 01219111",
    "แผนเรียนถอนตัวไหนได้บ้าง",
    "ต้องเก็บอีกกี่ตัวถึงจะยื่นจบได้",
  ])
    expect(scopeInput(msg, history)).toBeNull();
  const question = [{ role: "assistant", scopeQuestion: q }];
  expect(scopeInput("แบบหลังครับ", question)).toEqual({
    choice: "curriculum",
    question: q,
  });
  expect(scopeInput("อันแรกค่ะ", question)).toEqual({ choice: "timetable" });
  expect(await resolveScope(scopeInput(q, history), false)).toBe("clarify");
});

it("uses the latest plan context, asks on uncertainty, and handles numbered answers locally", async () => {
  window.history.replaceState({}, "", "/");
  localStorage.clear();
  localStorage.setItem("ku-language", "th");
  const root = "http://127.0.0.1:8000";
  const calls = [];
  const replies = [
    "clarify",
    "timetable",
    "curriculum",
    "curriculum",
    "timeout",
    "clarify",
    "timetable",
  ];
  const server = setupServer(
    http.get(root + "/metadata", () =>
      HttpResponse.json({
        dataset_version: "test",
        faculties: [],
        planner_enabled: true,
        chat_stream: true,
        max_credits: 22,
        grade_access_enabled: true,
      }),
    ),
    http.post(root + "/timetable/validate", () =>
      HttpResponse.json({ items: [], conflicts: [], total_credits: 0 }),
    ),
    http.post(root + "/chat/plan-scope", async ({ request }) => {
      calls.push(await request.json());
      const action = replies.shift();
      return action === "timeout"
        ? HttpResponse.error()
        : HttpResponse.json({ action });
    }),
  );
  server.listen({ onUnhandledRequest: "error" });
  try {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
    await waitFor(() => expect(input).toBeEnabled());
    const ask = async (q, re, n = 1) => {
      await user.type(input, q + "{enter}");
      await waitFor(() => expect(screen.getAllByText(re)).toHaveLength(n));
    };
    const choose = /หมายถึง 1\)/,
      empty = /ยังไม่มีวิชาในตารางครับ/,
      progress = /เช็กจากผลการเรียนเทอมไหน/;
    const same = "ขอดูแผนเรียนหน่อย";
    await ask(same, choose);
    expect(calls[0]).toEqual({ message: same, recent: [] });
    expect(screen.queryByText(progress)).toBeNull();
    await ask("1", empty);
    await ask(same, empty, 2);
    expect(calls[1].recent.at(-1)).toBe("timetable");
    await ask("เปลี่ยนเป็นแผนเรียนตามหลักสูตร", progress);
    await ask(same, progress, 2);
    expect(calls[3].recent.at(-1)).toBe("curriculum");
    await ask("แผนเรียนที่ว่า", choose, 2);
    await ask("ข้อ 2", progress, 3);
    expect(calls).toHaveLength(5);
    await ask(same, choose, 3);
    await ask("ผมหมายถึงอันที่จัดไว้แล้ว", empty, 3);
    expect(calls[6].recent.at(-1)).toBe("clarification");
    expect(calls[6].recent.length).toBe(1);
    expect(replies).toHaveLength(0);
  } finally {
    cleanup();
    server.close();
    localStorage.clear();
  }
}, 15000);
