import { expect, it } from "vitest";
import { chatTerm, planFollowUp, planPrompt } from "../utils/planConversation";
import { scenarioIntent } from "../utils/degreeScenarios";
const th = (x) => x;
it.each([
  "ถ้า F คอมโปร 1 จะเกิดอะไรขึ้น ต้องเรียนเพิ่มอีกกี่ปี",
  "สมมติเอฟสถิติ",
  "ถ้าคอม 1 ติด F",
  "ถ้า f calculus",
])("understands informal grade words in %s", (q) => {
  expect(scenarioIntent(q).grade).toBe("F");
});
it("continues a guest conversation without losing the original question", () => {
  const q = "ถ้า F แคลคูลัส ต้องเรียนเพิ่มปีมั้ย";
  const first = planPrompt(q, true, th).planPrompt;
  const next = planFollowUp(first, "เป็นตัวบังคับ", true, th);
  expect(planFollowUp(next.planPrompt, "ปีละครั้ง", true, th).text).toContain(
    "ปีหน้า",
  );
  expect(planFollowUp(next.planPrompt, "เทอม ๒/๖๙", true, th).connect).toEqual({
    question: q,
    semester: "2",
    year: "2569",
  });
  expect(planFollowUp(first, "เทอม 4", true, th).planPrompt).toBe(first);
  expect(planFollowUp(first, "ยกเลิก", true, th).planPrompt).toBeUndefined();
  expect(planFollowUp(first, "สนใจศิลปะ", true, th)).toBeNull();
  expect(chatTerm("คอมโปร 1").semester).toBe("");
});

it.each([
  "ไม่น่าเปิดได้นะ",
  "ซัมเมอร์ไม่น่าจะเปิด",
  "คงไม่เปิดครับ",
  "ไม่มีซัมเมอร์",
  "ไม่แน่ใจ",
])("keeps the annual offering in context for %s", (reply) => {
  const question = "ถ้า F คอมโปร 1 จะเกิดอะไรขึ้น ต้องเรียนเพิ่มอีกกี่ปี";
  let pending = planPrompt(question, true, th).planPrompt;
  for (const q of ["บังคับครับ", "ปีละครั้ง"])
    pending = planFollowUp(pending, q, true, th).planPrompt;
  const follow = planFollowUp(pending, reply, true, th);
  expect(follow.text).toContain("ปีหน้า");
  expect(follow.text).not.toMatch(/\p{Script=Han}/u);
  expect(follow.planPrompt.question).toBe(question);
  expect(planFollowUp(follow.planPrompt, "มีครับ", true, th).text).toContain(
    "วิชาต่อเนื่อง",
  );
  expect(planFollowUp(follow.planPrompt, "ไม่มีครับ", true, th).text).toContain(
    "จบตามเดิม",
  );
  expect(
    planFollowUp(follow.planPrompt, "เทอม 2/2569", true, th).connect.question,
  ).toBe(question);
  expect(
    planFollowUp(follow.planPrompt, "อยากเรียนดนตรี", true, th),
  ).toBeNull();
});
