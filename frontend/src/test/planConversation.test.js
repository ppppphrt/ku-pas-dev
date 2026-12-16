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
