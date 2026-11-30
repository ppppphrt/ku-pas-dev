import { expect, it } from "vitest";
import { allocationOptions, progressRows, summarizeGe } from "./ge";

it("uses the explicit revision once and keeps the registration source", () => {
  const items = [
    { course: { subject_code: "01234567" }, source: "KU-EDU" },
    { course: { subject_code: "01234568-67" } },
  ];
  expect(progressRows(items, ["01234567-67"], false)).toMatchObject([
    { code: "01234567-67", source: "KU-EDU" },
  ]);
  expect(progressRows(items, [], true).map(({ source }) => source)).toEqual([
    "KU-EDU",
    "Planned",
  ]);
});

it("counts each course once and keeps credit totals separate from coverage", () => {
  const land = {
    code: "01999111-67",
    credits: 2,
    status: "verified",
    competencies: [1, 4],
  };
  const course = {
    code: "01234567-67",
    credits: 3,
    status: "verified",
    competencies: [1, 3, 4],
  };
  const unverified = {
    code: "01234568-67",
    credits: 3,
    status: "unverified",
    competencies: [],
  };
  expect(allocationOptions(unverified, [4])).toEqual(["language"]);
  expect(allocationOptions(course, [4])).toEqual([
    "language",
    "core",
    "program",
  ]);
  const progress = summarizeGe(
    [land, course, unverified],
    { [course.code]: "core" },
    [4],
  );
  expect(progress.total).toBe(5);
  expect(progress.program).toBe(0);
  expect(progress.covered.program.size).toBe(0);
  expect(progress.covered.core.has(2)).toBe(false);
});
