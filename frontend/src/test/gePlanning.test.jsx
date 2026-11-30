import { afterEach, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { api } from "../services/courseApi";

const planned = {
  subject_code: "01003112-64",
  credits: 3,
  subject_name_en: "Planned class",
  campus: "บางเขน",
};
const geCourse = {
  subject_code: "01004101-67",
  credits: 3,
  subject_name_en: "GE course",
  campus: "บางเขน",
};

function slot(section_id, day) {
  return {
    section_id,
    section_code: section_id,
    campus: "บางเขน",
    schedule_complete: true,
    time_slots: [{ day, start: "13:00", end: "16:00" }],
  };
}

const current = slot("11", "Mon");
const replacement = slot("12", "Tue");
const added = slot("01", "Mon");

function setup(path) {
  localStorage.setItem("ku-language", "en");
  window.history.replaceState({}, "", path);
  vi.spyOn(api, "get").mockResolvedValue({
    data: { dataset_version: "test", min_credits: 9, max_credits: 22 },
  });
  return userEvent.setup();
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

it("compares registered and earlier courses with the original GE structure", async () => {
  const user = setup("/timetable");
  sessionStorage.setItem(
    "ku-registered-v1:ku-timetable-v2",
    JSON.stringify({
      academic_year: 2568,
      semester: 2,
      courses: [
        {
          subject_code: "01999111",
          subject_name: "Knowledge of the Land",
          enroll_status: "A",
          schedules: ["Sat 9:00-11:00 Room"],
        },
      ],
    }),
  );
  vi.spyOn(api, "post").mockImplementation(async (path, body) => ({
    data:
      path === "/ge/courses"
        ? {
            courses: body.codes.map((code) => ({
              code,
              status: "verified",
              credits: code === "01999111" ? 2 : 3,
              competencies: [1, 2, 4],
              matched_codes: [code],
            })),
          }
        : { items: [], conflicts: [] },
  }));
  render(<App />);
  await user.click(
    await screen.findByText("Compare GE courses with the 2567 curriculum"),
  );
  await screen.findByText(/01999111 · KU-EDU · 2 credits/);
  await user.type(
    screen.getByLabelText("Add codes from earlier semesters"),
    geCourse.subject_code,
  );
  await user.click(
    screen.getByRole("button", { name: "Check additional courses" }),
  );
  await user.selectOptions(
    await screen.findByLabelText(`Count toward ${geCourse.subject_code}`),
    "core",
  );
  expect(
    screen.getByLabelText("Total GE credits in this comparison"),
  ).toHaveValue(5);
});

it("applies a section switch and adds GE in one validated planner update", async () => {
  const user = setup("/chat?ge=fit");
  localStorage.setItem(
    "ku-timetable-v2",
    JSON.stringify({
      dataset_version: "test",
      items: [{ subject_code: planned.subject_code, section_id: "11" }],
    }),
  );
  const post = vi.spyOn(api, "post").mockImplementation(async (path, body) => ({
    data: path.startsWith("/chat")
      ? {
          message:
            "I found GE courses with a time conflict. See the suggested section switches below.",
          results: [],
          total_results: 0,
          alternatives: [
            {
              course: geCourse,
              section: added,
              change: { course: planned, section: current, replacement },
            },
          ],
          sources: { catalog: {}, ge: {} },
          state: body.state,
        }
      : {
          conflicts: [],
          items:
            body.items.length === 1
              ? [{ course: planned, section: current }]
              : [
                  { course: planned, section: replacement },
                  { course: geCourse, section: added },
                ],
        },
  }));
  render(<App />);
  await user.type(
    await screen.findByLabelText("Ask about GE courses"),
    geCourse.subject_code,
  );
  await user.click(screen.getByRole("button", { name: "Send message" }));
  const options = await screen.findByRole("region", {
    name: "GE options if you switch sections",
  });
  await user.click(
    within(options).getByRole("button", {
      name: "Apply section switch and add GE",
    }),
  );
  await within(options).findByText("Plan added.");
  const expected = [
    { subject_code: planned.subject_code, section_id: "12" },
    { subject_code: geCourse.subject_code, section_id: "01" },
  ];
  expect(
    post.mock.calls.filter(([path]) => path === "/timetable/validate"),
  ).toHaveLength(2);
  expect(post.mock.calls.at(-1)[1].items).toEqual(expected);
  expect(JSON.parse(localStorage.getItem("ku-timetable-v2")).items).toEqual(
    expected,
  );
});

it("shows highlighted timetable blocks and verified competency coverage in the plan previews", async () => {
  const user = setup("/chat?ge=browse");
  vi.spyOn(api, "post").mockImplementation(async (path, body) => ({
    data: path.startsWith("/chat")
      ? {
          message: "Found a GE course",
          total_results: 1,
          state: body.state,
          sources: { catalog: {}, ge: {} },
          results: [
            {
              course: geCourse,
              section: added,
              classification: {
                status: "verified",
                groups: [],
                competencies: [1, 4],
              },
              sections: [{ section: added, can_plan: true }],
            },
          ],
        }
      : { items: [], conflicts: [] },
  }));
  render(<App />);
  await user.type(
    await screen.findByLabelText("Ask about GE courses"),
    geCourse.subject_code,
  );
  await user.click(screen.getByRole("button", { name: "Send message" }));
  const previews = await screen.findAllByText("Preview weekly timetable");
  expect(previews).toHaveLength(2);
  for (const preview of previews) await user.click(preview);
  for (const name of ["Timetable by availability", "Timetable by competency"]) {
    expect(
      screen
        .getByRole("region", { name })
        .querySelector(".course-block-proposed"),
    ).toHaveTextContent(geCourse.subject_code);
  }
  const coverage = screen.getByRole("list", { name: "Competency coverage" });
  expect(coverage.querySelectorAll(".covered")).toHaveLength(2);
});
