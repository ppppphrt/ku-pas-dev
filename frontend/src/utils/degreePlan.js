import { registrationItems } from "./registeredTimetable";
import { DAYS, minutes, overlap } from "./timetable";

const base = (code) => code.split("-")[0];
const sameCourse = (left, right) =>
  left === right ||
  ((!left.includes("-") || !right.includes("-")) && base(left) === base(right));

export function planAvailability(report, planned) {
  const enrolled = registrationItems({
    ...report.period,
    courses: report.enrolled,
  });
  const items = [...enrolled, ...planned];
  return {
    items,
    slots: items.flatMap(({ section }) => section.time_slots),
    complete: items.every(({ section }) => section.schedule_complete),
    existing: items.map(({ course }) => course.subject_code),
  };
}

export function freeWindows(slots, start = "08:00", end = "18:00") {
  return DAYS.map((day) => {
    const meetings = slots
      .filter((slot) => slot.day === day)
      .sort((a, b) => a.start.localeCompare(b.start));
    const windows = [];
    let cursor = start;
    for (const meeting of meetings) {
      if (meeting.end <= cursor || meeting.start >= end) continue;
      if (minutes(meeting.start) - minutes(cursor) >= 30)
        windows.push([cursor, meeting.start]);
      cursor = meeting.end;
    }
    if (minutes(end) - minutes(cursor) >= 30) windows.push([cursor, end]);
    return { day, windows };
  });
}

export function prerequisiteNotice(l) {
  return l(
    "ตอนนี้ตรวจวิชาบังคับก่อนและวิชาเรียนควบไม่ได้ครับ ผมจึงยังยืนยันไม่ได้ว่าลงวิชาไหนได้ หรือถ้าถอนแล้วจะกระทบวิชาอื่นและปีจบอย่างไร",
    "Prerequisites and corequisites are unavailable. I can’t confirm eligibility, dependent courses or graduation delays.",
  );
}

export function assessCourse(course, report, availability) {
  const { complete, existing, slots } = availability;
  const result = (status, options = [], related = []) => ({
    status,
    options,
    related,
  });
  const byCode = new Map(report.courses.map((entry) => [entry.code, entry]));
  function enrollmentStatus(identity) {
    const matches = existing.filter((code) => sameCourse(code, identity));
    if (
      matches.includes(identity) ||
      matches.includes(byCode.get(identity)?.catalog_code)
    )
      return "existing";
    if (!matches.length) return null;
    const revisions = report.courses.filter(
      ({ code }) => base(code) === base(identity),
    );
    return matches.length === 1 && revisions.length === 1
      ? "existing"
      : "review";
  }

  if (course.state === "passed") return result("passed");
  if (course.state === "in_progress") return result("existing");
  const status = enrollmentStatus(course.code);
  if (status) return result(status);
  if (
    !complete ||
    report.requirements_incomplete ||
    report.prerequisites_unavailable
  )
    return result("review");

  const needed = new Map([[course.code, course]]);
  const related = new Map();
  let requiresApproval = false;
  for (const candidate of needed.values()) {
    for (const requirement of candidate.requirements) {
      if (requirement.status === "satisfied") continue;
      if (requirement.status === "review")
        return result("review", [], [requirement]);
      if (requirement.status === "blocked")
        return result("blocked", [], [requirement]);
      related.set(requirement.code, requirement);
      requiresApproval ||= requirement.status === "approval";
      const enrollment = enrollmentStatus(requirement.code);
      if (enrollment === "existing") continue;
      if (enrollment === "review") return result("review", [], [requirement]);
      const companion = byCode.get(requirement.code);
      if (!companion) return result("review", [], [requirement]);
      needed.set(companion.code, companion);
    }
  }
  const pair = [...related.values()];
  const pool = [...needed.values()].map((row) => {
    const sections = row.sections.filter((section) =>
      section.time_slots.every(
        (slot) => !slots.some((busy) => overlap(slot, busy)),
      ),
    );
    return { row, sections };
  });
  if (pool.some(({ row }) => row.credits == null || !row.sections.length))
    return result("unknown_schedule", [], pair);
  if (pool.some(({ sections }) => !sections.length))
    return result("conflict", [], pair);

  // Search a bounded set of combinations. Report uncertainty if the budget is exhausted.
  let attempts = 0;
  const options = [];
  function fit(index, selected, occupied) {
    if (index === pool.length) {
      options.push(selected);
      return;
    }
    const { row, sections } = pool[index];
    for (const section of sections) {
      if (options.length >= 3 || attempts >= 2000) break;
      attempts++;
      if (
        !section.time_slots.every(
          (slot) => !occupied.some((busy) => overlap(slot, busy)),
        )
      )
        continue;
      fit(
        index + 1,
        [...selected, { row, section }],
        [...occupied, ...section.time_slots],
      );
    }
  }
  if (pool.length > 12) return result("review", [], pair);
  fit(0, [], []);
  if (!options.length)
    return result(attempts >= 2000 ? "review" : "conflict", [], pair);
  return result(
    requiresApproval ? "approval" : pair.length ? "paired" : "fits",
    options,
    pair,
  );
}

const localDigits = (text) =>
  text
    .normalize("NFKC")
    .replace(/[๐-๙]/g, (digit) => "๐๑๒๓๔๕๖๗๘๙".indexOf(digit));

const romanLevels = { i: "1", ii: "2", iii: "3", iv: "4" };
const thaiLevels = { หนึ่ง: "1", สอง: "2", สาม: "3", สี่: "4" };
const geName =
  /ศึกษาทั่วไป|เจนเอด|(?<![a-z])(?:ge|gen[\s-]?ed|general education)(?![a-z])/i;
const geProgress =
  /ครบ(?:ตาม|แล้ว|หรือ|ไหม|มั้ย|$)|ขาด|เหลือ(?:อีก)?\s*(?:กี่\s*(?:หน่วยกิต|วิชา)|หน่วยกิต|วิชา|อะไร|เท่าไหร่)|พอ(?:หรือ|ไหม|มั้ย)|complete|enough|credits?\s+(?:short|left|remaining)|(?:progress|requirements?).*(?:my|met)/i;
const missingCourses =
  /(?:ขาด|เหลือ)\s*(?:ราย)?วิชา\s*(?:อะไร|ไหน|ใด|อีก)|ต้องเรียน\s*(?:(?:ราย)?วิชา\s*)?อะไร(?:อีก|.*(?:จบ|ขาด))|(?:what|which) courses?.*(?:left|still need|missing|graduate)/i;
const degreeProgress =
  /เหลือ(?:อีก)?\s*กี่\s*หน่วยกิต|เหลือ\s*หน่วยกิตเท่า(?:ไหร่|ไร)|หน่วยกิต.*(?:พอจบ|จะจบ)|ครบ\s*(?:ตาม\s*)?หลักสูตร|ความครบถ้วนของหลักสูตร|ยื่นจบ(?:ได้|หรือยัง|ไหม|มั้ย)|ดู(?:ผลการเรียน|เกรด)(?:ของ)?(?:ฉัน|ผม|เรา)|my degree progress|credits? (?:do i have )?(?:left|to graduate)|how many credits.*graduat|can i (?:apply to )?graduate/i;

export function degreeProgressIntent(question) {
  if (geName.test(question) && geProgress.test(question)) return "ge";
  if (missingCourses.test(question)) return "courses";
  return degreeProgress.test(question) ? "total" : null;
}

export function curriculumProgressAnswer(question, report, l) {
  const intent = degreeProgressIntent(question) || "total";
  const groups = report.groups || [];
  const ge =
    intent === "ge" ? groups.find(({ name }) => geName.test(name)) : null;
  if (intent === "ge" && !ge) {
    return l(
      "รายงานนี้ยังไม่ระบุหมวด GE จึงยังสรุปความครบถ้วนของหมวดนี้ไม่ได้ครับ",
      "This report does not identify a GE group, so its completion cannot be confirmed.",
    );
  }
  const missing = (ge ? ge.children || [] : groups).filter(
    ({ remaining }) => remaining > 0,
  );
  const summary = ge
    ? l(
        ge.remaining > 0
          ? "ตามรายงานนี้ GE ยังไม่ครบ"
          : "ตามรายงานนี้ หน่วยกิต GE ที่นับได้ครบตามเกณฑ์",
        ge.remaining > 0
          ? "GE is incomplete in this report."
          : "Counted GE credits meet the requirements in this report.",
      ) +
      "\n" +
      l(
        "นับได้ " +
          ge.earned +
          "/" +
          ge.required +
          " หน่วยกิต · ยังขาด " +
          ge.remaining +
          " หน่วยกิต",
        ge.earned +
          "/" +
          ge.required +
          " credits counted · " +
          ge.remaining +
          " still needed",
      )
    : l(
        "นับได้ " +
          report.earned +
          " หน่วยกิต · ยังขาดตามรายงาน " +
          report.remaining +
          " หน่วยกิต",
        report.earned +
          " credits counted · " +
          report.remaining +
          " still needed in this report",
      );
  const byGroup = missing.map(({ name, remaining }) =>
    l(
      name + " · ขาด " + remaining + " หน่วยกิต",
      name + " · " + remaining + " credits short",
    ),
  );
  if (intent === "courses") {
    const candidates = report.courses.filter(
      (row) =>
        row.state !== "passed" &&
        row.group &&
        missing.some(
          ({ id }) => row.group === id || row.group.startsWith(id + "."),
        ),
    );
    if (candidates.length) {
      byGroup.push(
        l(
          "รายวิชาที่ยังไม่ผ่านในหมวดที่ขาด (ตัวอย่างจากแผน)",
          "Examples of courses not yet passed in the incomplete groups",
        ),
        ...candidates
          .slice(0, 8)
          .map((row) =>
            [
              row.code,
              row.name,
              row.state === "in_progress"
                ? l("(กำลังเรียน)", "(In progress)")
                : "",
            ]
              .filter(Boolean)
              .join(" "),
          ),
      );
    }
  }
  return [
    report.sample &&
      l("อ้างอิงข้อมูลตัวอย่างในแผน", "Based on the sample plan."),
    summary,
    ...byGroup,
    Boolean(report.review_codes?.length) &&
      l(
        "ยังมีรายวิชาที่ต้องตรวจการนับหน่วยกิตเพิ่มเติม",
        "Some courses still need a credit review.",
      ),
    /ยื่นจบ|(?:apply to )?graduate/i.test(question) &&
      l(
        "ให้ตรวจเงื่อนไขการยื่นจบกับหลักสูตรและทะเบียนอีกครั้งครับ",
        "Confirm graduation application requirements with your program and registrar.",
      ),
  ]
    .filter(Boolean)
    .join("\n");
}

function normalizeName(text) {
  return localDigits(text)
    .toLowerCase()
    .replace(
      /(?:คอม(?:พิวเตอร์)?\s*โปร(?:แกรม(?:มิ่ง|มิง)?)?|คอม|\bcomp\s*(?:prog|programming)?)(?=\s*(?:[1-9]|หนึ่ง|สอง|สาม|สี่|i{1,3}\b|iv\b))/g,
      " programming ",
    )
    .replace(
      /คอมพิวเตอร์\s*โปรแกรม(?:มิ่ง|มิง)?|คอมโปร(?!แกรม)/g,
      " programming ",
    )
    .replace(
      /วิศวกรรมความรู้|(?<![a-z\d])(?:knowledge\s+engineer(?:ing)?|k\.?\s*e\.?)(?![a-z\d])/g,
      " knowledgeengineering ",
    )
    .replace(
      /(?:การ\s*)?(?:เขียน\s*)?โปรแกรม(?:มิ่ง|มิง|คอมพิวเตอร์)?|\b(?:computer\s+)?programming\b|\bprog\b/g,
      " programming ",
    )
    .replace(
      /ปฏิบัติการ(?:การ)?|แล็บ|แล็ป|แลบ|แลป|\blabs?\b|\blaborator(?:y|ies)\b/g,
      " lab ",
    )
    .replace(
      /โครงสร้างข้อมูล(?:และขั้นตอนวิธี)?|ดาต้า\s*สตรัค(?:เจอร์)?|\bdata\s+structures?(?:\s+and\s+algorithms?)?\b|\bdsa\b/g,
      " datastructure ",
    )
    .replace(
      /(?<![a-z\d])(?:iv|iii|ii|i)(?![a-z\d])/g,
      (level) => romanLevels[level],
    )
    .replace(
      /((?:programming|datastructure)(?:\s+lab)?\s*)(?:ที่\s*)?(หนึ่ง|สอง|สาม|สี่)/g,
      (_, title, level) => title + thaiLevels[level],
    )
    .replace(/[\s\p{P}]+/gu, "")
    .replace(/\d+/g, (number) => `[${number}]`);
}

// Keep a level when expanding an alias. The unqualified family name can
// span multiple pages of unrelated courses before the intended one appears.
export function catalogQueries(query) {
  const family = normalizeName(query).match(
    /^(lab)?programming(lab)?\[([1-4])\](lab)?$/,
  );
  const number = family?.[3] || localDigits(query).match(/\s([1-4])$/)?.[1];
  if (!number) return [query];
  const level = Object.keys(romanLevels)
    .find((key) => romanLevels[key] === number)
    .toUpperCase();
  if (!family) return [query, query.replace(/\s+[1-4๑-๔]$/, " " + level)];
  const lab = family[1] || family[2] || family[4];
  const expanded =
    (lab ? "Computer Programming Laboratory " : "Computer Programming ") +
    level;
  // Preserve a literal Thai or English title when already written with a Roman level.
  return /\s(?:I{1,3}|IV)$/i.test(query) ? [query, expanded] : [expanded];
}

function courseNames(course, allowUnnumbered) {
  const names = new Set();
  for (const title of [course.name, course.name_en].filter(Boolean)) {
    const normalized = normalizeName(title);
    names.add(normalized);
    const family = normalized.match(
      /^(lab)?(programming|datastructure)(lab)?(\[\d+\])?$/,
    );
    if (!family) continue;
    const [, prefix, subject, suffix, level = ""] = family;
    if (prefix || suffix) {
      names.add(`lab${subject}${level}`);
      names.add(`${subject}lab${level}`);
      names.add(`${subject}${level}lab`);
    }
    if (allowUnnumbered && level) {
      names.add(prefix || suffix ? `lab${subject}` : subject);
      if (prefix || suffix) names.add(`${subject}lab`);
    }
  }
  return [...names].filter(Boolean);
}

export function resolvePlanCourse(question, courses, previous) {
  const answer = (candidates) => ({
    course: candidates.length === 1 ? candidates[0] : null,
    candidates,
  });
  const codes = localDigits(question).match(/(?<!\d)\d{8}(?:-\d{2})?(?!\d)/g);
  if (codes) {
    return answer(
      courses.filter((row) =>
        codes.some(
          (code) => sameCourse(code, row.code) || code === row.catalog_code,
        ),
      ),
    );
  }

  const text = normalizeName(question);
  const numbered = /(?:programming|datastructure)(?:lab)?\[\d+\]/.test(text);
  const aliases = new Map(
    courses.map((row) => [row, courseNames(row, !numbered)]),
  );
  const hits = [];
  for (const [row, names] of aliases) {
    for (const name of names) {
      for (
        let start = text.indexOf(name);
        start >= 0;
        start = text.indexOf(name, start + name.length)
      ) {
        hits.push({ row, start, end: start + name.length });
      }
    }
  }
  if (hits.length) {
    // Prefer the containing title when a lecture name also appears inside a lab name.
    const specific = hits.filter(
      (hit) =>
        !hits.some(
          (other) =>
            other.start <= hit.start &&
            other.end >= hit.end &&
            (other.start < hit.start || other.end > hit.end),
        ),
    );
    return answer([...new Set(specific.map(({ row }) => row))]);
  }

  const fragment = normalizeName(
    question.replace(
      /ถ้าถอน|ถอน|ดรอป|ตกวิชา|สอบตก|ได้\s*f\b|จะกระทบ.*$|กระทบ.*$|ต้องเรียนเพิ่ม.*$|อยากลง|อยากเรียน|ลงวิชา|เรียนวิชา|ลงได้(?:ไหม|มั้ย)|เรียนได้(?:ไหม|มั้ย)|ได้(?:ไหม|มั้ย)|ติดอะไร|ต้องเรียนก่อน|เงื่อนไข|วิชาบังคับก่อน|หน่วยกิต|วัน(?:จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์|เสาร์|อาทิตย์)|วิชา|ครับ|ค่ะ|คะ|what if i (?:drop|fail|withdraw from)|can i take|can i enroll in|what are the requirements for|prerequisites for|[?？]/gi,
      "",
    ),
  );
  if (fragment.length >= 5 && !numbered) {
    const candidates = courses.filter((row) =>
      aliases.get(row).some((name) => name.includes(fragment)),
    );
    if (candidates.length) return answer(candidates);
  }

  if (
    /วิชานี้|ตัวนี้|^แล้ว\s*(?:(?:ผม|เรา|ฉัน|หนู)\s*)?(?:(?:ยัง|จะ|สามารถ)\s*)?(?:ลง|เรียน)(?:ได้|ทัน)|\b(?:this course|it|the same one)\b/i.test(
      question,
    )
  ) {
    return answer(courses.filter(({ code }) => code === previous));
  }
  return answer([]);
}

export function confirmCourseChoice(question, choices) {
  const pick = localDigits(question)
    .trim()
    .match(/^(?:(?:ข้อ|ตัว)(?:ที่)?|option)?\s*([1-6])[.)]?$/i);
  return pick
    ? choices[Number(pick[1]) - 1] || null
    : findPlanCourse(question, choices);
}

export function findPlanCourse(question, courses, previous) {
  return resolvePlanCourse(question, courses, previous).course;
}
