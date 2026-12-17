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

it("shows names, rooms and times in the grid itself, including overlapping meetings", () => {
  const meeting = (name, start, end, code) => ({
    course: { subject_name_en: name, subject_code: code, credits: 3 },
    section: {
      section_code: "450",
      schedule_complete: true,
      time_slots: [{ day: "Mon", start, end, location: "E11-5604" }],
    },
  });
  const items = [
    meeting("Software Testing", "12:00", "15:00", "01219343-65"),
    meeting("Deep Learning", "10:30", "11:00", "01204466-65"),
    meeting("Software Architecture", "10:00", "12:00", "01219449-65"),
  ];
  const view = (data) => (
    <LanguageProvider>
      <ChatTimetable items={data} />
    </LanguageProvider>
  );
  const { rerender } = render(view(items));
  const chart = screen.getByRole("figure");
  const lanes = chart.querySelectorAll(".chat-week-lane");
  expect(lanes).toHaveLength(2);
  const first = lanes[0].querySelector(".chat-week-slot");
  expect(first).toHaveTextContent("Software Architecture");
  expect(first).toHaveTextContent("01219449");
  expect(first).toHaveTextContent("10:00–12:00");
  expect(first).toHaveTextContent("E11-5604");
  expect(first).toHaveTextContent("450");
  expect(lanes[0]).toHaveTextContent("Software Testing");
  expect(lanes[1]).toHaveTextContent("Deep Learning");
  rerender(view([]));
  expect(chart).toHaveTextContent("Software Architecture");
});

it("keeps the name visible when there is no meeting to put in the grid", () => {
  render(
    <LanguageProvider>
      <ChatTimetable
        items={[
          {
            course: { subject_name_th: "การฝึกงาน", subject_code: "01234999" },
            section: { time_slots: [], schedule_complete: false },
          },
        ]}
      />
    </LanguageProvider>,
  );
  expect(screen.getByRole("figure")).toHaveTextContent("การฝึกงาน");
  expect(
    screen.getByRole("figure").querySelector(".chat-week-slot"),
  ).toBeNull();
});
