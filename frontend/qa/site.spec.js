import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const course = "เทคโนโลยีเกษตรสมัยใหม่";

async function openThai(page, path = "/") {
  await page.goto(path);
  await page.getByRole("button", { name: "ไทย", exact: true }).click();
}

async function ask(page, question) {
  await page.getByRole("textbox", { name: "ถามเรื่องรายวิชา GE" }).fill(question);
  await page.getByRole("button", { name: "ส่งข้อความ", exact: true }).click();
}

test("chat greets, applies a spoken time and remembers exclusions on follow-up", async ({ page }) => {
  test.setTimeout(60_000);
  await openThai(page);
  await ask(page, "สวัสดี");
  await expect(page.getByText(/สวัสดีครับ อยากเรียนเกี่ยวกับอะไร/)).toBeVisible();
  await expect(page.getByText(/เล่าเพิ่มได้ไหมครับ/)).toHaveCount(0);

  await ask(page, "อยากเรียนอะไรก็ได้ที่ไม่ใช่ภาษาอังกฤษ วันศุกร์หลังบ่ายโมง");
  const conversation = page.getByRole("log", { name: "ข้อความสนทนา" });
  await expect(conversation).toContainText(/วันศุกร์.*13:00.*เว้นวิชาภาษาอังกฤษ/s);
  await expect(conversation.getByRole("list", { name: "รายวิชาที่พบในคำตอบนี้" })).toBeVisible();

  await ask(page, "แล้ววันพุธล่ะ");
  await expect(conversation).toContainText(/วันพุธ.*13:00.*เว้นวิชาภาษาอังกฤษ/s, { timeout: 15_000 });
  await expect(page.getByText(/เล่าเพิ่มได้ไหมครับ/)).toHaveCount(0);
});

test("course discovery, GE and prerequisites, adding a section and browser persistence", async ({ page }) => {
  await openThai(page, "/courses");
  await page.getByRole("textbox", { name: "ค้นหารายวิชา", exact: true }).fill("01005101-67");
  await page.getByRole("button", { name: "ค้นหาวิชา", exact: true }).click();
  await page.getByRole("link", { name: course, exact: true }).click();
  await expect(page.getByRole("heading", { name: course, level: 1 })).toBeVisible();
  await expect(page.getByText("GE · วิชาศึกษาทั่วไป", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "เงื่อนไขก่อนลงทะเบียน" })).toBeVisible();
  await page.getByRole("radio", { name: /หมู่ 1 · เกษตร · บางเขน/ }).check();
  await page.getByRole("button", { name: "เพิ่มหมู่ที่เลือกลงตาราง" }).click();
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "จัดตารางเรียน" }).click();
  await expect(page.getByText(course, { exact: true }).first()).toBeVisible();
  await expect(page.getByText("3 หน่วยกิต", { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText(course, { exact: true }).first()).toBeVisible();
});

test("SKE demo shows missing credits, prerequisite graph, and withdrawal simulation", async ({ page }) => {
  await openThai(page, "/degree-plan");
  await page.getByRole("button", { name: "ดูกราฟตัวอย่าง" }).click();
  await expect(page.getByText("ยังขาด 126 หน่วยกิต", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "เวลาว่างในสัปดาห์" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "กราฟความสัมพันธ์รายวิชา" })).toBeVisible();
  await page.getByRole("combobox", { name: "ผลสมมติ" }).selectOption({ label: "ถอน (W)" });
  await page.getByRole("button", { name: "จำลองผล", exact: true }).click();
  await expect(page.getByRole("heading", { name: "กรณีสมมติที่กำลังดู" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /รายวิชาที่อาจได้รับผลกระทบ/ })).toBeVisible();
  await page.getByRole("button", { name: "เหลือกี่หน่วยกิต", exact: true }).click();
  await expect(page.getByRole("log")).toContainText(/126/);
});

test("demo account can sign in and out without university credentials", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in as demo student" }).click();
  await page.getByRole("button", { name: /Sign out/ }).click();
  await expect(page.getByRole("link", { name: "Try demo student" })).toBeVisible();
});

test("enrollment and feedback review have safe unconfigured states", async ({ page, request }) => {
  await page.goto("/enrollments");
  await expect(page.getByRole("heading", { name: "My registered courses" })).toBeVisible();
  await expect(page.getByText("Enrollment lookup is not configured.")).toBeVisible();
  await page.goto("/feedback/review");
  await expect(page.getByRole("heading", { name: "Review Chat GE feedback" })).toBeVisible();
  const response = await request.get("http://127.0.0.1:8209/api/ku-student/session");
  expect(response.ok()).toBeTruthy();
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(await response.json()).toMatchObject({ authenticated: false, expires_at: null });
  expect((await request.get("http://127.0.0.1:8209/api/ku-student/login")).status()).toBe(503);
});

test("key pages have accessible landmarks and named controls", async ({ page }) => {
  for (const [path, heading] of [
    ["/", "หาวิชาที่ใช่ ในเวลาที่ชอบ"],
    ["/courses", "ค้นหารายวิชา"],
    ["/timetable", "จัดตารางเรียน"],
    ["/degree-plan", "ความครบถ้วนของหลักสูตร"],
  ]) {
    await openThai(page, path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .withRules(["button-name", "image-alt", "label", "landmark-one-main", "link-name"])
      .analyze();
    expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })), path).toEqual([]);
  }
});
