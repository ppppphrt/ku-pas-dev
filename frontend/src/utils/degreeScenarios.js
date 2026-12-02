export function simulateSetbacks(courses, assumptions) {
  const byCode = new Map(courses.map((course) => [course.code, course]));
  const dependents = new Map();
  for (const course of courses) {
    if (course.state === "passed") continue;
    for (const rule of course.requirements) {
      if (rule.status === "satisfied") continue;
      if (!dependents.has(rule.code)) dependents.set(rule.code, []);
      dependents.get(rule.code).push({ course, rule });
    }
  }
  const affected = new Map();
  for (const [source, grade] of Object.entries(assumptions)) {
    if (!byCode.has(source) || byCode.get(source).state === "passed") continue;
    const distance = new Map([[source, 0]]);
    const queue = [source];
    for (const code of queue) {
      const depth = distance.get(code) + 1;
      for (const { course, rule } of dependents.get(code) || []) {
        if (!distance.has(course.code)) {
          distance.set(course.code, depth);
          queue.push(course.code);
        }
        if (distance.get(course.code) !== depth) continue;
        if (!affected.has(course.code))
          affected.set(course.code, { course, reasons: [] });
        const kind =
          rule.status === "review"
            ? "review"
            : depth > 1
              ? "downstream"
              : rule.type === "co"
                ? "concurrent"
                : grade === "F"
                  ? "approval"
                  : "mustPass";
        const reasons = affected.get(course.code).reasons;
        if (
          !reasons.some(
            (reason) =>
              reason.source === source &&
              reason.via === code &&
              reason.kind === kind,
          )
        ) {
          reasons.push({ source, via: code, grade, kind });
        }
      }
    }
  }
  return [...affected.values()];
}

export function curriculumTerms(courses, slots = []) {
  const terms = new Map();
  function term({ class_year, semester }) {
    const key = class_year * 10 + semester;
    if (!terms.has(key))
      terms.set(key, { key, class_year, semester, courses: [], slots: [] });
    return terms.get(key);
  }

  const unplaced = [];
  for (const course of courses) {
    if (!course.plan_periods?.length) unplaced.push(course);
    for (const period of course.plan_periods || [])
      term(period).courses.push(course);
  }
  for (const slot of slots) term(slot).slots.push(slot);

  const result = [...terms.values()].sort(
    (left, right) => left.key - right.key,
  );
  if (unplaced.length)
    result.push({ key: "unplaced", courses: unplaced, slots: [] });
  return result;
}

export function impactText(reason, l) {
  const notes = {
    approval: [
      "เรียนควบกับวิชาที่ต้องลงซ้ำได้เมื่ออาจารย์อนุมัติ",
      "Taking both in the retake term requires instructor approval.",
    ],
    mustPass: [
      "ต้องกลับไปเรียนวิชาบังคับก่อนให้ผ่าน",
      "Retake and pass the prerequisite first.",
    ],
    concurrent: [
      "ต้องจัดลงวิชาเรียนควบในภาคเดียวกัน หากยังไม่ผ่าน",
      "Plan to take both in the same term if the corequisite remains unmet.",
    ],
    downstream: [
      "อาจเลื่อนตามวิชาที่เป็นเงื่อนไข",
      "May be delayed by the course it depends on.",
    ],
    review: [
      "โปรดตรวจเงื่อนไขวิชากับภาควิชา",
      "Confirm the requirement with your department.",
    ],
  };
  return `${reason.via} · ${l(...notes[reason.kind])}`;
}

export function termName(semester, l) {
  return [
    l("ภาคต้น", "First semester"),
    l("ภาคปลาย", "Second semester"),
    l("ภาคฤดูร้อน", "Summer"),
  ][semester - 1];
}

export function plannedTerm(period, l) {
  return l(
    `ปี ${period.class_year} · ${termName(period.semester, l)}`,
    `Year ${period.class_year} · ${termName(period.semester, l)}`,
  );
}
