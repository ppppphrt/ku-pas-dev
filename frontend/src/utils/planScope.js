import { api } from "../services/courseApi";
import { academicIntent, sampleRequested } from "./adviser";

// The only context sent to the intent model is the last UI topic.
// Never serialize these private messages, reports, choices or timetable rows.
function topic(turn) {
  if (turn.scopeQuestion) return "clarification";
  if (turn.showTimetable || turn.scope === "timetable") return "timetable";
  if (turn.planPrompt || turn.scope === "curriculum" || turn.scenarioAnswer)
    return "curriculum";
  if (turn.planner || turn.action) return "timetable";
  if (turn.scenario) return "curriculum";
  if (turn.results) return "search";
  return "other";
}

const planWords =
  /แผน\s*(?:การ\s*)?เรียน|เช็[กค]แผน|ดูแผน(?:ของ|ที่|เดิม|หน่อย|$)|\bstudy plan\b/i;

export function scopeInput(message, messages) {
  const pending = messages.at(-1)?.scopeQuestion;
  const q = message.trim();
  if (!pending && !planWords.test(q)) return null;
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
    /รหัสนิสิต|รหัสผ่าน|\d{8}|[๐-๙]{8}|\b(?:password|transcript)\b/i.test(q)
  )
    return null;
  const recent = messages
    .filter((turn) => turn.role === "assistant")
    .slice(-1)
    .map(topic);
  return { message: q, recent };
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
  if (!enabled) return "clarify";
  try {
    const { data } = await api.post("/chat/plan-scope", input, {
      signal,
      timeout: 13000,
    });
    if (["timetable", "curriculum", "clarify", "other"].includes(data?.action))
      return data.action;
  } catch {
    // An unavailable classifier must not implicitly request grades.
  }
  return "clarify";
}
