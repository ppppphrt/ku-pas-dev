export const competencies = [
  "การสื่อสารและสารสนเทศ",
  "ภาวะผู้นำ",
  "การเป็นผู้ประกอบการ",
  "ทักษะการคิด",
  "พหุวัฒนธรรม",
  "การจัดการตนเอง",
  "การเรียนรู้ตลอดชีวิต",
  "ความเป็นพลเมือง",
];

export const coreSkills = [1, 2, 3];
export const programSkills = [4, 5, 6, 7, 8];
export const landCode = "01999111";
export const geCode = /^\d{8}(?:-\d{2})?$/;

export function progressRows(items, previous, includePlanned) {
  const rows = new Map();
  function add(code, name, source) {
    const base = code.split("-")[0];
    const current = rows.get(base);
    if (!current || (!current.code.includes("-") && code.includes("-"))) {
      rows.set(base, {
        code,
        name: name || current?.name,
        source: current?.source || source,
      });
    }
  }
  for (const { course, source } of items) {
    if (source !== "KU-EDU" && !includePlanned) continue;
    add(
      course.subject_code,
      course.subject_name_th || course.subject_name_en,
      source === "KU-EDU" ? "KU-EDU" : "Planned",
    );
  }
  for (const code of previous) add(code, "", "Entered manually");
  return [...rows.values()].slice(0, 120);
}

export function allocationOptions(row, required) {
  if (!row || row.credits == null) return [];
  if (row.code.split("-")[0] === landCode && row.status !== "ambiguous")
    return ["land"];
  const options = ["language"];
  if (row.status === "verified") {
    if (row.competencies.some((id) => coreSkills.includes(id)))
      options.push("core");
    if (row.competencies.some((id) => required.includes(id)))
      options.push("program");
  }
  return options;
}

export function summarizeGe(rows, assigned, required) {
  const totals = { land: 0, language: 0, core: 0, program: 0 };
  const covered = { core: new Set(), program: new Set() };
  for (const row of rows) {
    const options = allocationOptions(row, required);
    const selected =
      assigned[row.code] ?? (options.includes("land") ? "land" : "");
    if (!options.includes(selected)) continue;
    totals[selected] += row.credits;
    if (selected === "core" || selected === "program") {
      for (const id of row.competencies) covered[selected].add(id);
    }
  }
  return {
    ...totals,
    total:
      Math.min(2, totals.land) +
      Math.min(6, totals.language) +
      totals.core +
      totals.program,
    covered,
  };
}
