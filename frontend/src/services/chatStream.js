import { api } from "./courseApi";

// One event per line. A UTF-8 character or a line may span network chunks.
// Only a complete final event may replace the already usable course cards.
export async function* readChatStream(stream, language) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let finished = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = done ? "" : lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (!event.planner_required && typeof event.message !== "string")
          throw new Error("Invalid chat event");
        finished = !event.answer_pending;
        yield event;
        if (finished) return;
      }
      if (done)
        throw new Error(
          language === "th"
            ? "การเชื่อมต่อขาดก่อนที่ AI จะตอบเสร็จครับ"
            : "The connection ended before the AI reply was complete.",
        );
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function* chatReplies(body, mode, streaming, idle) {
  const ge = mode ? `&ge_mode=${mode}` : "";
  const timeout = 65000;
  if (streaming) {
    const { data } = await api.post(
      `/chat?stream=true${idle ? "&idle=true" : ""}${ge}`,
      body,
      {
        adapter: "fetch",
        responseType: "stream",
        timeout,
      },
    );
    yield* readChatStream(data, body.language);
    return;
  }
  // Older installations advertise no stream support.
  const { data } = await api.post(`/chat?quick=true${ge}`, body, { timeout });
  yield data;
  if (data.answer_pending)
    yield (
      await api.post(mode ? `/chat?ge_mode=${mode}` : "/chat", body, {
        timeout,
      })
    ).data;
}
