import {
  assessCourse,
  prerequisiteNotice,
  curriculumProgressAnswer,
  degreeProgressIntent,
  findPlanCourse,
  freeWindows,
} from "./degreePlan";
import { plannedTerm } from "./degreeScenarios";

const dayNames = {
  Mon: ["จันทร์", "Monday"],
  Tue: ["อังคาร", "Tuesday"],
  Wed: ["พุธ", "Wednesday"],
  Thu: ["พฤหัสบดี", "Thursday"],
  Fri: ["ศุกร์", "Friday"],
  Sat: ["เสาร์", "Saturday"],
  Sun: ["อาทิตย์", "Sunday"],
};
function namedDay(question) {
  const text = question.toLowerCase();
  return Object.keys(dayNames).find(
    (day) =>
      dayNames[day].some((name) => text.includes(name.toLowerCase())) ||
      (day === "Thu" && text.includes("พฤหัส")) ||
      new RegExp(`\\b${day.toLowerCase()}\\b`).test(text),
  );
}

const courseStates = {
  passed: ["ผ่านแล้ว", "Passed"],
  in_progress: ["ลงทะเบียนแล้ว", "Enrolled"],
  failed: ["เคยได้ F", "Previously failed"],
  withdrawn: ["เคยถอน", "Withdrawn"],
  pending: ["ยังไม่มีผลผ่าน", "No passing grade"],
};
const ruleStates = {
  satisfied: ["ผ่านเงื่อนไขแล้ว", "Requirement met"],
  blocked: ["ต้องเรียนให้ผ่านก่อน", "Must pass first"],
  concurrent: ["เรียนพร้อมกันได้ในภาคเดียวกัน", "Can take in the same term"],
  approval: [
    "เคยได้ F · เรียนควบได้เมื่ออาจารย์อนุมัติ",
    "Previous F · instructor approval required to take together",
  ],
  review: ["ตรวจเงื่อนไขกับภาควิชา", "Confirm the rule with your department"],
};
const assessments = {
  passed: ["มีผลผ่านวิชานี้แล้ว", "You have already passed this course."],
  existing: [
    "มีวิชานี้ในตารางที่นำมาคำนวณแล้ว",
    "This course is already in the timetable used here.",
  ],
  blocked: [
    "ยังลงไม่ได้ตามเงื่อนไขวิชาบังคับก่อน",
    "A prerequisite must be passed first.",
  ],
  review: [
    "ข้อมูลยังไม่พอประเมินได้ครบ",
    "There is insufficient information to assess this course.",
  ],
  unknown_schedule: [
    "ยังไม่มีหมู่เรียนที่มีเวลาครบหรือข้อมูลหน่วยกิตสำหรับวิชาที่ต้องลง",
    "Complete section times or credit information are missing.",
  ],
  no_matching_day: [
    "ยังไม่พบหมู่เรียนในวันที่ถามจากชุดข้อมูล",
    "No catalog section matches the requested day.",
  ],
  conflict: [
    "หมู่เรียนที่มีข้อมูลชนกับตาราง หรือชนระหว่างวิชาที่ต้องเรียนพร้อมกัน",
    "Available sections overlap with your timetable or with a companion course.",
  ],
  approval: [
    "มีชุดหมู่เรียนที่จัดเวลาได้ · ต้องขออนุมัติอาจารย์ก่อนลงทะเบียน",
    "A set of sections fits. Get instructor approval before registering.",
  ],
  paired: [
    "มีชุดหมู่เรียนที่จัดพร้อมวิชาเรียนควบได้",
    "A set of sections fits together with the corequisite.",
  ],
  fits: [
    "มีหมู่เรียนที่ลงแผนได้ตามเวลาที่มี",
    "A section fits your timetable.",
  ],
};

function followOn(course, report) {
  return report.courses.filter((other) =>
    other.requirements.some(({ code }) => code === course.code),
  );
}

function requirementText(requirement, l) {
  const type = {
    pre: l("วิชาบังคับก่อน", "Prerequisite"),
    co: l("วิชาเรียนควบ", "Corequisite"),
  }[requirement.type];
  const status = `${type || l("เงื่อนไขรายวิชา", "Course requirement")} · ${l(...ruleStates[requirement.status])}`;
  return requirement.alternative
    ? `${status} · ${l("อีกทางเลือกตามเอกสาร", "Alternative in the curriculum")} ${requirement.alternative}`
    : status;
}

const windowText = (windows, l) =>
  windows.length
    ? windows.map(([start, end]) => `${start}–${end}`).join(", ")
    : l("ไม่มีช่วงว่างตั้งแต่ 30 นาที", "No opening of 30 minutes or more");
const meetingsText = (section, l) =>
  section.time_slots
    .map(({ day, start, end }) => `${l(...dayNames[day])} ${start}–${end}`)
    .join(", ");

function planAnswer(question, report, availability, previous, l) {
  if (degreeProgressIntent(question)) {
    return [curriculumProgressAnswer(question, report, l), previous];
  }
  const course = findPlanCourse(question, report.courses, previous);
  if (course) {
    const title = `${course.code} ${course.name}`;
    if (
      /ปีไหน|ภาคไหน|เทอมไหน|ชั้นปี|ปีที่เท่าไร|recommended term|which (?:year|semester|term)/i.test(
        question,
      )
    ) {
      const terms = (course.plan_periods || []).map((period) =>
        plannedTerm(period, l),
      );
      return [
        [
          title,
          ...(terms.length
            ? terms
            : [
                l(
                  "แผนไม่ได้ระบุภาคสำหรับวิชานี้",
                  "The curriculum gives no recommended term for this course.",
                ),
              ]),
          l(
            "ปีและภาคนี้เป็นตำแหน่งในแผนหลักสูตร",
            "These are recommended curriculum terms.",
          ),
        ].join("\n"),
        course.code,
      ];
    }
    if (
      report.prerequisites_unavailable &&
      /ต่อยอด|ต่อวิชา|วิชาต่อเนื่อง|ปลดล็อก|follow.on|unlock|ติดอะไร|เงื่อนไข|เรียนก่อน|วิชาบังคับ|requirements?|prereq|coreq/i.test(
        question,
      )
    ) {
      return [title + "\n" + prerequisiteNotice(l), course.code];
    }
    if (
      /ต่อยอด|ต่อวิชา|วิชาต่อเนื่อง|ปลดล็อก|follow.on|unlock/i.test(question)
    ) {
      const following = followOn(course, report).map(
        (row) => `${row.code} ${row.name}`,
      );
      return [
        `${title}\n${following.join("\n") || l("ไม่พบวิชาต่อเนื่องในแผนนี้", "No follow-on courses appear in this plan.")}`,
        course.code,
      ];
    }
    if (
      /ติดอะไร|เงื่อนไข|เรียนก่อน|วิชาบังคับ|เกรด|ผ่านหรือยัง|requirements?|prereq|coreq|grade/i.test(
        question,
      )
    ) {
      const rules = course.requirements.map(
        (rule) => `${rule.code} ${rule.name} · ${requirementText(rule, l)}`,
      );
      return [
        [
          title,
          `${l(...courseStates[course.state])}${course.grade ? ` · ${course.grade}` : ""}`,
          ...rules,
        ].join("\n"),
        course.code,
      ];
    }
    if (/หน่วยกิต|credits?/i.test(question)) {
      return [
        course.credits == null
          ? `${title} · ${l("ยังไม่มีข้อมูลหน่วยกิต", "Credits unavailable")}`
          : `${title} · ${course.credits} ${l("หน่วยกิต", "credits")}`,
        course.code,
      ];
    }
    const day = namedDay(question);
    const sectionsOnDay =
      day &&
      course.sections.filter(
        (section) =>
          section.time_slots.some((slot) => slot.day === day) &&
          (!/เฉพาะ|เท่านั้น|\bonly\b/i.test(question) ||
            section.time_slots.every((slot) => slot.day === day)),
      );
    const fit = assessCourse(
      sectionsOnDay ? { ...course, sections: sectionsOnDay } : course,
      report,
      availability,
    );
    if (
      sectionsOnDay?.length === 0 &&
      course.sections.length &&
      fit.status === "unknown_schedule"
    ) {
      fit.status = "no_matching_day";
    }
    const option =
      fit.options[0]?.map(
        ({ row, section }) =>
          `${row.code} · ${l("หมู่", "Section")} ${section.section_code} · ${meetingsText(section, l)}`,
      ) || [];
    const reasons = fit.related.map(
      (rule) => `${rule.code} ${rule.name} · ${requirementText(rule, l)}`,
    );
    return [
      [
        title,
        l(...assessments[fit.status]),
        ...reasons,
        ...option,
        ...(option.length
          ? [
              l(
                "เวลาหมู่เรียนมาจากชุดข้อมูลอ้างอิง โปรดตรวจเทอมที่เลือกใน MyKU",
                "Section times come from the catalog snapshot. Confirm the selected term in MyKU.",
              ),
            ]
          : []),
      ].join("\n"),
      course.code,
    ];
  }
  if (
    /\d{8}|ลง(?:วิชา|ได้ไหม|ได้มั้ย)|เงื่อนไข|ติดอะไร|\b(?:prereq|coreq|can i take)\b/i.test(
      question,
    )
  ) {
    return [
      l(
        "ระบุชื่อวิชาในแผนให้ชัดเจนเพื่อเช็กเงื่อนไขและตารางครับ",
        "Enter an unambiguous course name from your plan to check eligibility and times.",
      ),
      previous,
    ];
  }
  if (/ว่าง|free time|available time|free slots/i.test(question)) {
    if (!availability.complete)
      return [
        l(
          "ตารางที่ใช้มีเวลาไม่ครบ จึงยังสรุปเวลาว่างไม่ได้ครับ",
          "The timetable is incomplete, so free periods cannot be confirmed.",
        ),
        previous,
      ];
    const requestedDay = namedDay(question);
    const days = freeWindows(availability.slots).filter(
      ({ day }) => !requestedDay || requestedDay === day,
    );
    return [
      days
        .map(
          ({ day, windows }) =>
            `${l(...dayNames[day])} · ${windowText(windows, l)}`,
        )
        .join("\n"),
      previous,
    ];
  }
  if (
    /หน่วยกิต|ครบ|จบ|เหลือ.*วิชา|ต้องเรียนอะไร|credits?|progress|graduat|courses? (?:are )?(?:left|remaining)/i.test(
      question,
    )
  ) {
    return [curriculumProgressAnswer(question, report, l), previous];
  }
  return [
    l(
      "ถามได้ครับว่าเหลือกี่หน่วยกิต วันไหนยังว่าง หรือพิมพ์ชื่อวิชาเพื่อเช็กว่าลงได้ไหมและติดเงื่อนไขอะไร",
      "Ask how many credits remain, which days are free, or enter a course name to check requirements and scheduling.",
    ),
    previous,
  ];
}

export {
  dayNames,
  courseStates,
  assessments,
  followOn,
  requirementText,
  windowText,
  meetingsText,
  planAnswer,
};
