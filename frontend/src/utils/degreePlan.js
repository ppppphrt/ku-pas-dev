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

const normalize = (text) => text.toLocaleLowerCase().replace(/\s+/g, "");

export function findPlanCourse(question, courses, previous) {
  const code = question.match(/(?<!\d)\d{8}(?:-\d{2})?(?!\d)/)?.[0];
  if (code) {
    const all = courses.filter(
      (row) => sameCourse(code, row.code) || code === row.catalog_code,
    );
    return all.length === 1 ? all[0] : null;
  }
  const text = normalize(question);
  const names = (row) => [row.name, row.name_en].filter(Boolean).map(normalize);
  const matches = courses.filter((row) =>
    names(row).some((name) => text.includes(name)),
  );
  if (matches.length) return matches.length === 1 ? matches[0] : null;

  const fragment = normalize(
    question.replace(
      /อยากลง|อยากเรียน|ลงวิชา|เรียนวิชา|ลงได้(?:ไหม|มั้ย)|เรียนได้(?:ไหม|มั้ย)|ได้(?:ไหม|มั้ย)|ติดอะไร|ต้องเรียนก่อน|เงื่อนไข|วิชาบังคับก่อน|หน่วยกิต|วัน(?:จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์|เสาร์|อาทิตย์)|วิชา|ครับ|ค่ะ|คะ|can i take|can i enroll in|what are the requirements for|prerequisites for|[?？]/gi,
      "",
    ),
  );
  if (fragment.length >= 5) {
    const partial = courses.filter((row) =>
      names(row).some((name) => name.includes(fragment)),
    );
    if (partial.length) return partial.length === 1 ? partial[0] : null;
  }
  if (
    /วิชานี้|ตัวนี้|แล้ว.*(?:ลง|เรียน)|\b(?:this course|it|the same one)\b/i.test(
      question,
    )
  ) {
    return courses.find((row) => row.code === previous) || null;
  }
  return null;
}
