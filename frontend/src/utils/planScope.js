import { api } from "../services/courseApi";
import { academicIntent, sampleRequested } from "./adviser";

import { explanations, answerContext } from "./answerContext";

const planWords =
  /แผน\s*(?:การ\s*)?เรียน|เช็[กค]แผน|ดูแผน(?:ของ|ที่|เดิม|หน่อย|$)|\bstudy plan\b/i;

export function scopeInput(message, messages, frame) {
  const pending = messages.at(-1)?.scopeQuestion;
  const q = message.trim();
  if (pending) {
    const choice = q.replace(/(?:ครับ|ค่ะ|คะ|นะ|หน่อย|[?!]|\s)+$/u, "");
    if (
      /^(?:(?:ข้อ|แบบ|อัน|อย่าง|ตัวเลือก)(?:ที่)?\s*)?(?:1|๑|แรก|หนึ่ง|ตาราง(?:เรียน)?|timetable)$/i.test(
        choice,
      )
    )
      return { choice: "timetable" };
    if (
      /^(?:(?:ข้อ|แบบ|อัน|อย่าง|ตัวเลือก)(?:ที่)?\s*)?(?:2|๒|หลัง|สอง|(?:ตาม)?หลักสูตร|แผนหลักสูตร|curriculum)$/i.test(
        choice,
      )
    )
      return { choice: "curriculum", question: pending };
  }
  // Keep personal academic requests on the existing private path, even
  // when they include ambiguous plan wording.
  if (
    sampleRequested(q) ||
    academicIntent(q.replace(planWords, "")) ||
    /รหัสนิสิต|รหัสผ่าน|(?:ติด|ได้)\s*[A-FW]\b|\d{8}|[๐-๙]{8}|\b(?:password|transcript)\b/i.test(
      q,
    )
  )
    return null;
  const last = messages.findLast((turn) => turn.role === "assistant");
  const context =
    frame || (last && answerContext(last, { metadata: {} }, null, []));
  return {
    message: q,
    recent: context ? [context.topic] : [],
    ...(context?.sources.length ? { sources: context.sources } : {}),
    ...(context?.focus ? { focus: context.focus } : {}),
  };
}

export function askScope(question, l) {
  return {
    scopeQuestion: question,
    text: l(
      "หมายถึง 1) ดูตารางเรียนที่จัดไว้ หรือ 2) วางแผนตามหลักสูตรว่าเหลือวิชาอะไรบ้างครับ?",
      "Do you mean 1) your saved weekly timetable or 2) your degree plan and remaining requirements?",
    ),
  };
}

export async function resolveScope(input, enabled, signal) {
  if (input.choice) return input.choice;
  const fallback =
    planWords.test(input.message) || input.recent.includes("clarification")
      ? "clarify"
      : "other";
  if (!enabled) return fallback;
  try {
    const { data } = await api.post("/chat/plan-scope", input, {
      signal,
      timeout: 13000,
    });
    if (["private", "offline", "fallback"].includes(data?.engine))
      return fallback;
    if (data?.action === "add_request") {
      const name = typeof data.course === "string" ? data.course.trim() : "";
      return { kind: "add", arg: input.message.includes(name) ? name : "" };
    }
    if (
      ["timetable", "curriculum", "clarify", "other", ...explanations].includes(
        data?.action,
      )
    )
      return data.action;
  } catch {
    // An unavailable classifier must not implicitly request grades.
  }
  return fallback;
}
