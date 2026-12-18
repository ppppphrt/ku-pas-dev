import { expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readChatStream } from "../services/chatStream";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import App from "../App";

it("decodes fragmented Thai UTF-8 and rejects a stream missing its final answer", async () => {
  const bytes = new TextEncoder().encode(
    '{"message":"ผลค้นหา","answer_pending":true}\n',
  );
  const stream = new ReadableStream({
    start(controller) {
      for (const b of bytes) controller.enqueue(Uint8Array.of(b));
      controller.close();
    },
  });
  const replies = readChatStream(stream, "th");
  expect((await replies.next()).value.message).toBe("ผลค้นหา");
  await expect(replies.next()).rejects.toThrow("การเชื่อมต่อขาด");
});

it("shows the cards before generation finishes and reuses the final turn on the next search", async () => {
  window.history.replaceState({}, "", "/");
  localStorage.setItem("ku-language", "th");
  const root = "http://127.0.0.1:8000";
  const calls = [];
  let channel;
  const server = setupServer(
    http.get(root + "/metadata", () =>
      HttpResponse.json({
        dataset_version: "test",
        faculties: [],
        planner_enabled: true,
        chat_stream: true,
        max_credits: 22,
      }),
    ),
    http.post(root + "/timetable/validate", () =>
      HttpResponse.json({ items: [], conflicts: [], total_credits: 0 }),
    ),
    http.post(root + "/chat/plan-scope", () =>
      HttpResponse.json({ action: "other" }),
    ),
    http.post(root + "/chat", async ({ request }) => {
      const url = new URL(request.url);
      calls.push([url.pathname + url.search, await request.json()]);
      return new HttpResponse(
        new ReadableStream({
          start(controller) {
            channel = controller;
          },
        }),
        { headers: { "Content-Type": "application/x-ndjson" } },
      );
    }),
  );
  server.listen({ onUnhandledRequest: "error" });
  const send = (data) =>
    channel.enqueue(new TextEncoder().encode(JSON.stringify(data) + "\n"));
  const data = {
    message: "ผลค้นหา",
    state: { interest: "ถ่ายภาพ", days: ["Thu"] },
    total_results: 1,
    notice: "",
    sources: { catalog: {}, ge: {} },
    results: [
      {
        course: {
          subject_code: "01218321-65",
          subject_name_th: "การสำรวจด้วยภาพถ่าย",
          credits: 3,
          sections: [],
        },
        classification: { status: "unknown", groups: [], competencies: [] },
        sections: [],
      },
    ],
  };
  try {
    const user = userEvent.setup();
    render(<App />);
    const input = await screen.findByLabelText("ถามเรื่องรายวิชา GE");
    await user.type(input, "อยากฝึกถ่ายภาพวันพฤหัสบดี{Enter}");
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0][0]).toBe("/chat?stream=true&idle=true");
    send({ ...data, engine: "local-rules-fast", answer_pending: true });
    await screen.findByText(/ผลค้นหาพร้อมแล้ว กำลังเรียบเรียง/);
    expect(screen.getByRole("button", { name: "ดูผลลัพธ์" })).toBeEnabled();
    expect(input).toBeEnabled();
    await user.type(input, "ถ้าอังคารล่ะ");
    send({ ...data, engine: "llm-api", message: "คำอธิบายจากโมเดล" });
    channel.close();
    await screen.findByText("คำอธิบายจากโมเดล");
    expect(input).toHaveValue("ถ้าอังคารล่ะ");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(calls).toHaveLength(2));
    const [url, body] = calls[1];
    expect(url).toBe("/chat?stream=true");
    expect(body.state).toEqual(data.state);
    expect(body.history.map((turn) => turn.content)).toEqual([
      "อยากฝึกถ่ายภาพวันพฤหัสบดี",
      "คำอธิบายจากโมเดล",
    ]);
    send({ ...data, engine: "llm-api", message: "ตัวเลือกวันอังคาร" });
    channel.close();
    await screen.findByText("ตัวเลือกวันอังคาร");
  } finally {
    server.close();
    localStorage.clear();
  }
});
