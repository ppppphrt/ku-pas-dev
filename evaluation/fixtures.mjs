// Use KU-PAS's actual recommendation and timetable utilities with no services or credentials.
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
// The frontend sources use bundler-style extensionless relative imports.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("./") && !specifier.endsWith(".js"))
      specifier += ".js";
    return next(specifier, context);
  },
});
const output = {};
const { alternativesFor } = await import("../frontend/src/utils/adviser.js");
const { selectionAnswer } =
  await import("../frontend/src/utils/planSelection.js");
for (const c of JSON.parse(
  readFileSync(new URL("./gold.json", import.meta.url)),
)) {
  if (!c.profile) continue;
  const courses = c.profile.map((state, i) => ({
    code: "0999000" + i,
    name:
      ["ตรรกะ", "การออกแบบ", "เครือข่าย", "ฐานข้อมูล", "สถิติ"][i] + " (สมมติ)",
    state,
    grade: { passed: "B", withdrawn: "W", failed: "F" }[state],
    credits: 3,
    group: "1",
    requirements: [],
    sections: [
      {
        section_id: "s" + i,
        section_code: "01",
        campus: "บางเขน",
        schedule_complete: true,
        time_slots: [
          {
            day: ["Mon", "Tue", "Wed", "Thu", "Fri"][i],
            start: "09:00",
            end: "11:00",
          },
        ],
      },
    ],
  }));
  const report = {
    sample: true,
    period: { academic_year: 2569, semester: 1 },
    enrolled: [],
    courses,
    groups: [{ id: "1", name: "วิชาบังคับ", remaining: 9 }],
    prerequisites_unavailable: c.incomplete,
    requirements_incomplete: c.incomplete,
  };
  const suggestions = alternativesFor(report, []);
  const reply = (req, prev) =>
    selectionAnswer(
      { ...req, question: "", add: true },
      report,
      [],
      prev,
      (t) => t,
      suggestions,
      22,
    );
  const initial = reply({ kind: "unfinished" });
  const choices = initial.scenario.list.map((_, i) => ({
    number: i + 1,
    days: initial.scenario.meetings[i].map((s) => s.day),
  }));
  const sets = {};
  for (let mask = 1; mask < 2 ** choices.length; mask++) {
    const indices = choices.map((_, i) => i).filter((i) => mask & (1 << i));
    const r =
      indices.length === choices.length
        ? initial
        : reply({ kind: "selection", indices }, initial.scenario);
    sets[indices.map((i) => i + 1).join(",")] = {
      codes: r.scenario.selected.map((i) => r.scenario.list[i].code),
      confirmable: r.action?.kind === "confirm",
      text: r.text,
    };
  }
  output[c.id] = { choices, sets };
}

console.log(JSON.stringify(output));
