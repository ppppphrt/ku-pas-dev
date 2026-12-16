import { expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { api } from "../services/courseApi";
import { DEMO_SECTIONS, DEMO_TIMETABLE_KEY } from "../utils/demoStudent";

vi.mock("../services/courseApi", async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, DEMO_MODE: true };
});

it("imports sample sections into a separate demo timetable and restores them on sign-in", async () => {
  window.history.replaceState({}, "", "/login");
  localStorage.setItem("ku-language", "en");
  const guest = JSON.stringify({ dataset_version: "test", items: [] });
  localStorage.setItem("ku-timetable-v2", guest);
  const get = vi.spyOn(api, "get").mockResolvedValue({
    data: {
      dataset_version: "test",
      min_credits: 9,
      max_credits: 22,
      data_source: "Test",
    },
  });
  const post = vi.spyOn(api, "post").mockImplementation(async (_url, body) => ({
    data: {
      conflicts: [],
      items: body.items.map(({ subject_code, section_id }, index) => ({
        course: {
          subject_code,
          credits: 3,
          subject_name_en: "Sample " + index,
        },
        section: {
          section_id,
          section_code: "1",
          time_slots: [{ day: "Mon", start: "09:00", end: "10:00" }],
        },
      })),
    },
  }));
  try {
    const user = userEvent.setup();
    render(<App />);
    await user.click(
      await screen.findByRole("button", { name: "Sign in as demo student" }),
    );
    const button = await screen.findByRole("button", {
      name: "Import sample timetable",
    });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(
      await screen.findByRole("link", { name: "Sample 0" }),
    ).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(DEMO_TIMETABLE_KEY)).items).toEqual(
      DEMO_SECTIONS,
    );
    expect(localStorage.getItem("ku-timetable-v2")).toBe(guest);
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByText(/No courses selected/);
    expect(
      screen.queryByRole("link", { name: "Sample 0" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Try demo student" }));
    await user.click(
      screen.getByRole("button", { name: "Sign in as demo student" }),
    );
    expect(
      await screen.findByRole("link", { name: "Sample 0" }),
    ).toBeInTheDocument();
    expect(
      post.mock.calls.every(([url]) => url === "/timetable/validate"),
    ).toBe(true);
  } finally {
    get.mockRestore();
    post.mockRestore();
    sessionStorage.clear();
    localStorage.clear();
  }
});

it.each([true, false])(
  "loads personal suggestions on the first turn (sample %s)",
  async (sample) => {
    window.history.replaceState({}, "", "/login");
    localStorage.setItem("ku-language", "en");
    const get = vi
      .spyOn(api, "get")
      .mockResolvedValue({
        data: {
          dataset_version: "test",
          grade_access_enabled: true,
          faculties: [],
        },
      });
    const post = vi.spyOn(api, "post").mockImplementation(async (url, body) => {
      if (url === "/timetable/validate")
        return { data: { items: [], conflicts: [] } };
      if (
        url !== (sample ? "/degree-plan/demo?track=coop" : "/degree-plan/pilot")
      )
        throw Error("Unexpected endpoint");
      return {
        data: {
          sample,
          period: {
            academic_year: body.academic_year,
            semester: body.semester,
          },
          program: "Synthetic major",
          completed_bases: ["01219114"],
          enrolled: [],
          groups: [{ id: "1", remaining: 3 }],
          remaining: 3,
          courses: ["01219114", "01219116"].map((code, i) => ({
            code,
            name: i ? "New course" : "Old course",
            state: i ? "pending" : "passed",
            group: "1",
            credits: 3,
            sections: [],
            requirements: [],
          })),
        },
      };
    });
    try {
      const user = userEvent.setup();
      render(<App />);
      if (sample)
        await user.click(await screen.findByText("Try fictional grades"));
      await user.selectOptions(await screen.findByLabelText("Semester"), "2");
      if (!sample) {
        await user.type(
          screen.getByLabelText("10-digit student ID"),
          "6500000001",
        );
        await user.type(
          screen.getByLabelText("Personal grade access code"),
          "synthetic-only-0000000000000000000000",
        );
        await user.click(screen.getByText("Use my plan"));
        expect(
          post.mock.calls.some(([url]) => url.startsWith("/degree-plan")),
        ).toBe(false);
        await user.click(
          screen.getByRole("checkbox", { name: /Allow KU-PAS/ }),
        );
      }
      await user.click(
        screen.getByText(sample ? "Chat with sample plan" : "Use my plan"),
      );
      await screen.findByText(/Synthetic major/);
      await user.click(screen.getByText("Suggest courses I still need"));
      await screen.findByText(/New course/);
      expect(screen.queryByText(/Old course/)).toBeNull();
      expect(JSON.stringify([localStorage, sessionStorage])).not.toMatch(
        /Synthetic major|6500000001|synthetic-only/,
      );
      await user.click(
        screen.getByText(sample ? "Exit sample" : "Clear private data"),
      );
      expect(screen.queryByText(/Synthetic major|New course/)).toBeNull();
    } finally {
      get.mockRestore();
      post.mockRestore();
      sessionStorage.clear();
      localStorage.clear();
    }
  },
);
