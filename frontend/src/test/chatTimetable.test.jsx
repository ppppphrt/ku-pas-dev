import { expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ChatTimetable from "../components/ChatTimetable";
import { LanguageProvider } from "../context/LanguageContext";
import { runCommand } from "../utils/chatActions";

it("renders weekend meetings and partial registrations without a misleading total", async () => {
  const items = [
    {
      source: "KU-EDU",
      course: {
        subject_code: "01230000",
        subject_name_th: "วิชาทดลอง",
        credits: null,
      },
      section: {
        schedule_complete: false,
        time_slots: [
          { day: "Sat", start: "06:30", end: "08:00" },
          { day: "Sun", start: "18:30", end: "20:30" },
        ],
      },
    },
  ];
  localStorage.setItem("ku-language", "th");
  try {
    render(
      <LanguageProvider>
        <ChatTimetable items={items} />
      </LanguageProvider>,
    );
    const chart = screen.getByRole("figure", { name: "ตารางเรียนรายสัปดาห์" });
    expect(chart).toHaveTextContent("บางวิชามีเวลาเรียนไม่ครบ");
    expect(chart).not.toHaveTextContent("หน่วยกิต");
    expect(chart).toHaveTextContent("06:00");
    expect(chart).toHaveTextContent("22:00");
    await userEvent.setup().click(within(chart).getByRole("button"));
    expect(chart).toHaveTextContent("เสาร์ 06:30–08:00");
    expect(chart).toHaveTextContent("อาทิตย์ 18:30–20:30");
    expect(chart).toHaveTextContent("KU-EDU");
  } finally {
    localStorage.removeItem("ku-language");
  }
});

it("doesn't show a successful timetable snapshot on rejected saves", async () => {
  const result = await runCommand(
    { kind: "confirm" },
    { plan: [] },
    { addPlan: vi.fn().mockResolvedValue(false) },
    null,
    (th) => th,
  );
  expect(result.showTimetable).toBe(false);
  expect(result.text).toContain("ยังบันทึกไม่ได้");
});
