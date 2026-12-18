import { expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import App from "../App";
import { answerContext, explainAnswer } from "../utils/answerContext";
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
    "origin",
    "storage",
    "access",
    "enrollment",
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
    await ask("เอามาจากไหนนะ ยังไม่ได้ loginเลย", /แผนทดลองที่บันทึกไว้/);
    expect(calls[7]).toEqual({
      message: "เอามาจากไหนนะ ยังไม่ได้ loginเลย",
      recent: ["timetable"],
      sources: ["browser"],
    });
    await ask("งั้นถ้ากลับไปเปิดในมือถืออะ", /เปลี่ยนเครื่อง/);
    expect(calls[8].focus).toBe("origin");
    await ask("แล้วเพื่อนที่ยืมคอมไปล่ะ", /เครื่องร่วมกัน/);
    await ask("สรุปลงจริงไปแล้วใช่มั้ย", /การจัดตารางในแอปนี้ไม่ได้ลงทะเบียน/);
    expect(replies).toHaveLength(0);
  } finally {
    cleanup();
    server.close();
    localStorage.clear();
  }
}, 15000);

it("distinguishes displayed sources without sending private rows or prior explanations", () => {
  const table = { storage: "browser", metadata: { catalog_fallback: true } };
  const item = { source: "KU-EDU", course: { subject_code: "01234567" } };
  const chart = { showTimetable: true, role: "assistant", text: "private" };
  const mixed = answerContext(chart, table, null, [item, {}]);
  expect(mixed.sources).toEqual(["kuedu", "browser"]);
  const th = (s) => s;
  expect(explainAnswer(mixed, "origin", th)).toMatch(/KU-EDU.*เบราว์เซอร์/);
  expect(answerContext(chart, table, { sample: true }, [item]).sources).toEqual(
    ["demo"],
  );
  expect(
    answerContext(chart, { ...table, storage: "account" }, null, [{}]).sources,
  ).toEqual(["account"]);
  expect(answerContext({ results: [item] }, table, null, []).sources).toEqual([
    "backup",
  ]);
  expect(answerContext({ planPrompt: {} }, table, null, []).sources).toEqual([
    "unconnected",
  ]);
  expect(
    answerContext({ scope: "curriculum" }, table, { sample: false }, [])
      .sources,
  ).toEqual(["kuedu"]);
  const results = answerContext({ results: [item] }, table, null, []);
  expect(explainAnswer(results, "reliability", th)).toContain("ปีและเทอม");
  const msg = "How did you know that?";
  expect(
    scopeInput(msg, [{ ...chart, context: { ...mixed, focus: "storage" } }]),
  ).toEqual({
    message: msg,
    recent: ["timetable"],
    sources: ["kuedu", "browser"],
    focus: "storage",
  });
});
