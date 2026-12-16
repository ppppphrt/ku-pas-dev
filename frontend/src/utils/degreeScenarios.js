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

export function scenarioIntent(question) {
  const delay =
    /เรียน(?:เพิ่ม|ต่ออีก|เกิน).*ปี|เพิ่ม(?:อีก)?(?:หนึ่ง|1)?ปี|จบ(?:ช้า|ไม่ทัน|ทันไหม|เลื่อน)|เลื่อนจบ|ต้อง.*อีกปี|extra year|graduat.*(?:delay|late)|delay.*graduat/i.test(
      question,
    );
  const impact =
    /เกิดอะไร|มีผลอะไร|กระทบ|affected courses?|impact|what.*happen/i.test(
      question,
    );
  const hypothetical = /ถ้า|สมมติ|จำลอง|what if|suppose/i.test(question);
  const outcome =
    /ถอน|ดรอป|(?:ถ้า|สมมติ|ติด|ได้)\s*w\b|withdraw|\bdrop\b/i.test(question)
      ? "W"
      : /(?:ถ้า|สมมติ|ได้|ติด|เกรด)\s*(?:f\b|เอฟ)|(?:^|\s)f(?=\s|$)|สอบตก|\bfail(?:ed)?\b/i.test(
            question,
          )
        ? "F"
        : null;
  return {
    grade: hypothetical || impact || delay ? outcome : null,
    impact,
    delay,
  };
}

export function scenarioCoursePrompt(candidates, l) {
  if (candidates.length < 2) {
    return l(
      "ขอชื่อวิชาเต็ม ๆ ได้ไหมครับ ผมยังจับคู่กับรายวิชาในแผนไม่ได้ พิมพ์ชื่อเต็มหรือรหัสวิชามา แล้วผมจะช่วยเช็กผลกระทบต่อให้ครับ",
      "Could you give me the full course name? I couldn't match it to a course in the plan. Reply with the name or code and I'll continue checking the impact.",
    );
  }
  return [
    l(
      "หมายถึงวิชาไหนครับ พิมพ์ชื่อหรือเลขหน้าตัวเลือกได้เลย",
      "Which course did you mean? Reply with its name or option number.",
    ),
    ...candidates
      .slice(0, 6)
      .map(
        (course, index) =>
          `${index + 1}. ${l(course.name, course.name_en || course.name)} (${course.code})`,
      ),
  ].join("\n");
}

export function scenarioNameReply(question) {
  return (
    question.trim().length <= 100 &&
    !/[?？]|^(?:อยาก(?:หา|เรียน|ได้)|หา(?:ราย)?วิชา|แนะนำ|สนใจ|วันไหน|สวัสดี|เริ่มใหม่|find\b|search\b|recommend\b|hi\b|hello\b)/i.test(
      question.trim(),
    )
  );
}

export function scenarioAnswer(
  assumptions,
  affected,
  l,
  { delay = false } = {},
) {
  const items = Object.entries(assumptions)
    .map(([code, grade]) => `${code} = ${grade}`)
    .join(", ");
  const summary = l(
    `กรณีสมมติ ${items} · อาจกระทบ ${affected.length} วิชา`,
    `Scenario ${items} · ${affected.length} potentially affected courses`,
  );
  const direct = affected.filter(({ reasons }) =>
    reasons.some(({ source, via }) => source === via),
  );
  const later = affected.filter((entry) => !direct.includes(entry));
  function examples(rows, heading, limit) {
    return rows.length
      ? [
          rows.length > limit
            ? `${heading} · ${l("ตัวอย่าง", "Examples")}`
            : heading,
          ...rows
            .slice(0, limit)
            .map(
              ({ course, reasons }) =>
                `• ${course.code} ${course.name} · ${reasons.map((reason) => impactText(reason, l)).join(" / ")}`,
            ),
        ].join("\n")
      : "";
  }
  const parts = [
    summary,
    examples(
      direct,
      l(
        `กระทบโดยตรง ${direct.length} วิชา`,
        `${direct.length} directly affected courses`,
      ),
      6,
    ),
    examples(
      later,
      l(
        `อาจกระทบต่ออีก ${later.length} วิชา`,
        `${later.length} further courses may be affected`,
      ),
      4,
    ),
    delay
      ? l(
          "ยังสรุปไม่ได้ว่าต้องเรียนเพิ่มปี ถ้าลงซ้ำและผ่านทันภาคที่ต้องเรียนวิชาต่อ ก็ยังมีโอกาสจบตามแผน ระยะเวลาขึ้นกับภาคที่เปิดสอนและการจัดวิชาที่เหลือ",
          "The plan alone cannot tell whether you need an extra year. You may still graduate on time if you can retake and pass before your follow-on courses. The actual delay depends on offerings and the rest of your schedule.",
        )
      : l(
          "ภาคที่ลงได้จริงขึ้นกับการเปิดสอนและการอนุมัติ",
          "Actual timing depends on offerings and approvals.",
        ),
  ];
  return parts.filter(Boolean).join("\n\n");
}
