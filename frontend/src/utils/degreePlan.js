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
  if (!complete || report.requirements_incomplete) return result("review");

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

function normalizeName(text) {
  return localDigits(text)
    .toLowerCase()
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
