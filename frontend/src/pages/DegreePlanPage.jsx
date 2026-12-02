import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import CourseGraph from "../components/CourseGraph";
import DegreeCompletion from "../components/DegreeCompletion";
import DegreeScenarios, { DegreeTimeline } from "../components/DegreeScenarios";
import {
  scenarioAnswer,
  scenarioCoursePrompt,
  scenarioIntent,
  plannedTerm,
  simulateSetbacks,
} from "../utils/degreeScenarios";
import { useLanguage } from "../hooks/useLanguage";
import { useTimetable } from "../hooks/useTimetable";
import { api, errorMessage } from "../services/courseApi";
import {
  assessCourse,
  confirmCourseChoice,
  findPlanCourse,
  freeWindows,
  planAvailability,
  resolvePlanCourse,
} from "../utils/degreePlan";
import "./DegreePlanPage.css";

const POLICY =
  "https://legal.psd.ku.ac.th/files/laws/J9RWvX_1711094289.pdf#page=5";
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

function CourseFlow({ course, report, select, l }) {
  const kind = (type) => (["pre", "co"].includes(type) ? type : "other");
  const incoming = course.requirements.map((rule) => ({
    ...rule,
    kind: kind(rule.type),
    note: requirementText(rule, l),
    linkable: report.courses.some(({ code }) => code === rule.code),
  }));
  const outgoing = followOn(course, report).flatMap((row) =>
    row.requirements
      .filter(({ code }) => code === course.code)
      .map((rule) => ({
        code: row.code,
        name: row.name,
        type: rule.type,
        kind: kind(rule.type),
        note: requirementText(rule, l),
        linkable: true,
      })),
  );
  let focusNote = l(...courseStates[course.state]);
  if (course.grade && course.state !== "failed")
    focusNote += ` · ${l("เกรด", "Grade")} ${course.grade}`;
  return (
    <CourseGraph {...{ course, incoming, outgoing, focusNote, select, l }} />
  );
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
    const summary = l(
      `นับได้ ${report.earned} หน่วยกิต เหลือตามข้อมูลที่นับได้ ${report.remaining} หน่วยกิต`,
      `${report.earned} credits counted. ${report.remaining} credits remain based on the matched records.`,
    );
    const missing = report.groups.filter((group) => group.remaining > 0);
    const byGroup = missing.map(
      (group) =>
        `${group.name} · ${group.remaining} ${l("หน่วยกิต", "credits")}`,
    );
    if (
      /เหลือ.*วิชา|ต้องเรียนอะไร|courses? (?:are )?(?:left|remaining)/i.test(
        question,
      )
    ) {
      const candidates = report.courses.filter(
        (row) =>
          !["passed", "in_progress"].includes(row.state) &&
          row.group &&
          missing.some(
            ({ id }) => row.group === id || row.group.startsWith(id + "."),
          ),
      );
      if (candidates.length) {
        byGroup.push(
          l(
            "ตัวอย่างวิชาที่ยังไม่ผ่านในหมวดที่ขาด",
            "Examples of uncompleted courses in those groups",
          ),
        );
        byGroup.push(
          ...candidates.slice(0, 8).map((row) => `${row.code} ${row.name}`),
        );
      }
    }
    const review = report.review_codes.length
      ? l(
          `ต้องตรวจการนับเพิ่ม ${report.review_codes.length} รายวิชา`,
          `${report.review_codes.length} courses need a credit review.`,
        )
      : "";
    return [[summary, ...byGroup, review].filter(Boolean).join("\n"), previous];
  }
  return [
    l(
      "ถามได้ครับว่าเหลือกี่หน่วยกิต วันไหนยังว่าง หรือพิมพ์ชื่อวิชาเพื่อเช็กว่าลงได้ไหมและติดเงื่อนไขอะไร",
      "Ask how many credits remain, which days are free, or enter a course name to check requirements and scheduling.",
    ),
    previous,
  ];
}

export default function DegreePlanPage() {
  const { language } = useLanguage();
  const l = (th, en) => (language === "th" ? th : en);
  const timetable = useTimetable();
  const { hash, search } = useLocation();
  const student = timetable.student;
  const studentLoginEnabled = Boolean(student?.enabled);
  const failedStudentLogin =
    new URLSearchParams(search).get("student-login") === "failed";
  const [year, setYear] = useState(String(new Date().getFullYear() + 543));
  const [semester, setSemester] = useState("1");
  const [key, setKey] = useState("");
  const [sampleTrack, setSampleTrack] = useState("coop");
  const [loaded, setReport] = useState(null);
  const [studentReport, setStudentReport] = useState(false);
  const report = studentReport && !student?.authenticated ? null : loaded;
  const [selected, setSelected] = useState("");
  const [includePlanned, setIncludePlanned] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [save, setSave] = useState("");
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [assumptions, setAssumptions] = useState({});
  const lastCourse = useRef("");
  const pendingScenario = useRef(null);
  const request = useRef(null);
  const chatEnd = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (hash === "#degree-chat") {
      document
        .getElementById("degree-chat")
        ?.scrollIntoView?.({ block: "nearest" });
    } else if (
      report &&
      (hash === "#degree-completion" || (studentReport && !hash))
    ) {
      document
        .getElementById("degree-completion")
        ?.scrollIntoView?.({ block: "start" });
    } else if (
      report &&
      ((report.sample && !hash) || hash === "#course-graph")
    ) {
      document
        .getElementById("course-graph")
        ?.scrollIntoView?.({ block: "start" });
    }
  }, [hash, report, studentReport]);
  useEffect(() => {
    if (messages.length && chatEnd.current)
      chatEnd.current.scrollTop = chatEnd.current.scrollHeight;
  }, [messages]);

  function clear() {
    request.current?.abort();
    setBusy(false);
    setReport(null);
    setStudentReport(false);
    setMessages([]);
    setAssumptions({});
    setQuestion("");
    setError("");
    setSave("");
    lastCourse.current = "";
    pendingScenario.current = null;
  }

  async function load(event) {
    event.preventDefault();
    const sample = event.nativeEvent.submitter?.value === "demo";
    clear();
    if (
      !Number.isInteger(Number(year)) ||
      Number(year) < 2500 ||
      Number(year) > 2700
    ) {
      setError(
        l(
          "ใส่ปีการศึกษาเป็น พ.ศ. ระหว่าง 2500–2700",
          "Enter a Buddhist Era year between 2500 and 2700.",
        ),
      );
      return;
    }
    if (!sample && studentLoginEnabled && !student.authenticated) return;
    if (!sample && !studentLoginEnabled && key.trim().length < 32) {
      setError(
        l(
          "กรอกรหัสส่วนตัวที่เปิดสิทธิ์ดูผลการเรียน",
          "Enter an access code with permission to view grades.",
        ),
      );
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const { data } = await api.post(
        sample
          ? `/degree-plan/demo?track=${sampleTrack}`
          : studentLoginEnabled
            ? "/degree-plan/student-report"
            : "/degree-plan/report",
        { academic_year: Number(year), semester: Number(semester) },
        {
          signal: controller.signal,
          headers:
            sample || studentLoginEnabled
              ? {}
              : { "X-Enrollment-Key": key.trim() },
        },
      );
      if (controller.signal.aborted) return;
      if (!sample && studentLoginEnabled) {
        student.showRegistration({ ...data.period, courses: data.enrolled });
        setStudentReport(true);
      }
      setReport(data);
      const firstWithRules = data.courses.find(
        (row) => row.requirements.length,
      );
      const exampleSource =
        sample &&
        data.courses.find((row) =>
          firstWithRules?.requirements.some(({ code }) => code === row.code),
        );
      setSelected(
        data.sample_source?.focus ||
          (exampleSource || firstWithRules || data.courses[0])?.code ||
          "",
      );
      setKey("");
    } catch (err) {
      if (controller.signal.aborted) return;
      if (studentLoginEnabled && !sample && err.response?.status === 401)
        student.expire();
      if (!controller.signal.aborted)
        setError(
          err.response?.status === 403
            ? l(
                "รหัสไม่ถูกต้อง หมดอายุ หรือยังไม่มีสิทธิ์ดูผลการเรียน",
                "This code is invalid, expired or lacks grade access.",
              )
            : err.response?.status === 401 && studentLoginEnabled
              ? l(
                  "เซสชันนิสิตหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง",
                  "Your student session expired. Sign in again.",
                )
              : errorMessage(err),
        );
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const availability = report
    ? planAvailability(
        report,
        includePlanned && !report.sample ? timetable.catalogItems : [],
      )
    : null;
  if (availability && includePlanned && !report.sample && !timetable.ready)
    availability.complete = false;
  const course = report?.courses.find((row) => row.code === selected);
  const fit = course ? assessCourse(course, report, availability) : null;
  const impact =
    report && Object.keys(assumptions).length
      ? simulateSetbacks(report.courses, assumptions)
      : [];

  function select(code) {
    setSelected(code);
    setSave("");
    lastCourse.current = code;
  }

  function ask(value) {
    const text = value.trim();
    if (!text || !report) return;
    const previous = lastCourse.current || selected;
    const intent = scenarioIntent(text);
    const pending = pendingScenario.current;
    const choice =
      pending && !intent.grade
        ? confirmCourseChoice(text, pending.choices)
        : null;
    const outcome = intent.grade || (choice && pending.grade);
    const delay = intent.delay || Boolean(choice && pending.delay);
    pendingScenario.current = null;
    let answer, code;
    if (outcome) {
      const resolved = choice
        ? { course: choice, candidates: [] }
        : resolvePlanCourse(text, report.courses, previous);
      const source = resolved.course;
      if (!source) {
        if (resolved.candidates.length > 1) {
          pendingScenario.current = {
            grade: outcome,
            delay,
            choices: resolved.candidates.slice(0, 6),
          };
        }
        answer = scenarioCoursePrompt(resolved.candidates, l);
      } else if (source.state === "passed") {
        answer = l(
          `${source.name} มีผลผ่านในรายงานนี้แล้ว ลองเลือกวิชาที่ยังไม่ผ่านเพื่อจำลองได้ครับ`,
          `${source.name_en || source.name} has a passing result in this report. Choose an uncompleted course to simulate.`,
        );
      } else {
        code = source.code;
        const next = { ...assumptions, [code]: outcome };
        setAssumptions(next);
        answer = scenarioAnswer(
          next,
          simulateSetbacks(report.courses, next),
          l,
          { delay },
        );
      }
    } else if ((intent.impact || delay) && Object.keys(assumptions).length) {
      answer = scenarioAnswer(assumptions, impact, l, { delay });
    } else {
      [answer, code] = planAnswer(text, report, availability, previous, l);
    }
    if (code && code !== selected) select(code);
    setMessages((old) => [...old.slice(-38), { question: text, answer }]);
    setQuestion("");
  }

  async function addOption(option) {
    const ok = await timetable.addPlan(
      option.map(({ row, section }) => ({
        course: { subject_code: row.catalog_code, credits: row.credits },
        section,
      })),
    );
    setSave(
      ok
        ? l(
            "เพิ่มหมู่เรียนลงตารางแผนแล้ว",
            "Added these sections to your planned timetable.",
          )
        : l(
            "ยังเพิ่มไม่ได้ โปรดตรวจเวลาเรียน วิชาซ้ำ และจำนวนหน่วยกิตในหน้าตารางเรียน",
            "Unable to add these sections. Review times, duplicate courses and credits in the timetable.",
          ),
    );
  }

  return (
    <main id="main" className="container degree-page">
      <p className="eyebrow">KU-PAS · KU EduPlan</p>
      <h1>{l("ความครบถ้วนของหลักสูตร", "Degree progress")}</h1>
      <p className="degree-intro">
        {l(
          "ดูหน่วยกิตที่นับได้จากผลการเรียน เช็กเงื่อนไขวิชา และหาหมู่เรียนที่เข้ากับตารางของภาคที่เลือก",
          "Use your grades to check degree progress, course requirements and sections that fit the term you select.",
        )}
      </p>
      {studentLoginEnabled && (
        <div className="degree-card degree-report-header">
          {student.authenticated ? (
            <>
              <p>
                {l(
                  "ยืนยันตัวตนด้วยบัญชีนิสิตแล้ว",
                  "University student account verified",
                )}
              </p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await student.signOut();
                    clear();
                  } catch {
                    setError(
                      l(
                        "ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง",
                        "Could not sign out. Please try again.",
                      ),
                    );
                  }
                }}
              >
                {l(
                  "ออกจากระบบนิสิตใน KU-PAS",
                  "Sign out of KU-PAS student session",
                )}
              </button>
            </>
          ) : student.ready ? (
            <a className="button primary" href={student.loginUrl}>
              {l("เข้าสู่ระบบด้วย KU ALL-Login", "Sign in with KU ALL-Login")}
            </a>
          ) : (
            <p role="status">
              {l("กำลังตรวจสอบบัญชีนิสิต…", "Checking student session…")}
            </p>
          )}
        </div>
      )}
      {failedStudentLogin && !student?.authenticated && (
        <p role="alert" className="notice error">
          {l(
            "ยืนยันบัญชีนิสิตไม่สำเร็จ ลองเข้าสู่ระบบใหม่",
            "Student verification failed. Sign in again.",
          )}
        </p>
      )}
      <form className="degree-card degree-access" onSubmit={load}>
        <label>
          {l("ปีการศึกษา (พ.ศ.)", "Academic year (B.E.)")}
          <input
            type="number"
            min="2500"
            max="2700"
            required
            value={year}
            onChange={(e) => {
              clear();
              setYear(e.target.value);
            }}
          />
        </label>
        <label>
          {l("ภาคเรียนที่ต้องการวางแผน", "Term to plan")}
          <select
            value={semester}
            onChange={(e) => {
              clear();
              setSemester(e.target.value);
            }}
          >
            <option value="1">{l("ภาคต้น", "First semester")}</option>
            <option value="2">{l("ภาคปลาย", "Second semester")}</option>
            <option value="3">{l("ภาคฤดูร้อน", "Summer")}</option>
          </select>
        </label>
        {!studentLoginEnabled && (
          <label>
            {l("รหัสส่วนตัวสำหรับดูผลการเรียน", "Private grade access code")}
            <input
              type="password"
              autoComplete="off"
              maxLength={256}
              value={key}
              onChange={(e) => {
                clear();
                setKey(e.target.value);
              }}
            />
          </label>
        )}
        <label>
          {l(
            "เดโมวิศวกรรมซอฟต์แวร์และความรู้ (SKE) 2565",
            "SKE 2565 example curriculum",
          )}
          <select
            value={sampleTrack}
            onChange={(event) => {
              clear();
              setSampleTrack(event.target.value);
            }}
          >
            <option value="coop">
              {l("แผนสหกิจศึกษา", "Cooperative education")}
            </option>
            <option value="exchange">
              {l(
                "แผนสำหรับนิสิตแลกเปลี่ยนต่างประเทศ",
                "International exchange",
              )}
            </option>
          </select>
        </label>
        <div className="degree-actions">
          {(!studentLoginEnabled || student.authenticated) && (
            <button className="primary" value="report" disabled={busy}>
              {studentLoginEnabled
                ? l(
                    "โหลดผลการเรียนและตารางเรียน",
                    "Load grades and registered classes",
                  )
                : l("ดึงผลการเรียน", "Load my grades")}
            </button>
          )}
          <button value="demo" disabled={busy}>
            {l("ดูกราฟตัวอย่าง", "View example graph")}
          </button>
        </div>
      </form>
      {busy && (
        <p role="status">
          {l("กำลังโหลดแผนหลักสูตร…", "Loading your degree plan…")}
        </p>
      )}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {report && (
        <>
          <div className="degree-report-header">
            <p role="status">
              <strong>
                {report.sample_source && language !== "th"
                  ? "Software and Knowledge Engineering (International Program)"
                  : report.program}
              </strong>
              {report.sample_source &&
                ` · ${l("หลักสูตร", "Curriculum")} ${report.sample_source.year} · ${l(report.sample_source.track_th, report.sample_source.track_en)}`}
              {report.campus && ` · ${report.campus}`} ·{" "}
              {l("ข้อมูลก่อนภาคที่เลือก", "Grades before the selected term")}
            </p>
            <div className="degree-actions">
              <a className="button" href="#degree-completion">
                {l("ดูความครบถ้วนตามหมวด", "View curriculum completion")}
              </a>
              <a className="button" href="#course-graph">
                {l("ไปที่กราฟรายวิชา", "Jump to course graph")}
              </a>
              <a className="button" href="#degree-timeline">
                {l("ดูแผนรายภาค", "View term plan")}
              </a>
              <a className="button" href="#degree-scenario">
                {l("จำลอง F หรือถอน", "Simulate F or W")}
              </a>
              {studentReport && (
                <Link className="button" to="/timetable">
                  {l("ดูตารางเรียนที่ลงทะเบียน", "Open registered timetable")}
                </Link>
              )}
              <button type="button" onClick={clear}>
                {l("ล้างรายงาน", "Clear report")}
              </button>
            </div>
          </div>
          {report.sample && (
            <p className="notice">
              {report.sample_source
                ? l(
                    `หลักสูตรและแผนอ้างอิง มคอ. 2 หน้า ${report.sample_source.pages} ตามเลขหน้าที่พิมพ์ในเอกสาร เกรดเป็นข้อมูลสมมติ เวลาเรียนอ้างอิงจากแค็ตตาล็อก`,
                    `Curriculum and study plan from TQF 2, printed pages ${report.sample_source.pages}. Grades are fictional. Section times come from the catalog.`,
                  )
                : l(
                    "ตัวอย่างนี้ใช้เกรด หมวดวิชา และเงื่อนไขสมมติ เวลาเรียนอ้างอิงจากแค็ตตาล็อก",
                    "The sample uses fictional grades, curriculum groups and requirements. Section times come from the catalog.",
                  )}
            </p>
          )}
          <div className="degree-workspace">
            <DegreeCompletion
              key={report.program}
              report={report}
              onCourse={select}
              courseStates={courseStates}
              l={l}
            />
            <section
              className="degree-card"
              aria-labelledby="degree-availability"
            >
              <h2 id="degree-availability">
                {l("เวลาว่างในสัปดาห์", "Weekly availability")}
              </h2>
              <p>
                {l(
                  "แสดงช่วงว่างตั้งแต่ 30 นาที ระหว่าง 08:00–18:00 จากตารางลงทะเบียนภาคที่เลือก",
                  "Shows openings of at least 30 minutes between 08:00 and 18:00, based on registration for the selected term.",
                )}
              </p>
              {!report.sample && (
                <label className="degree-check">
                  <input
                    type="checkbox"
                    checked={includePlanned}
                    onChange={(e) => {
                      setIncludePlanned(e.target.checked);
                      setSave("");
                    }}
                  />
                  {l(
                    "รวมวิชาที่วางไว้ในตาราง KU-PAS",
                    "Include courses in my KU-PAS timetable",
                  )}
                </label>
              )}
              {availability.complete ? (
                <ul className="degree-windows">
                  {freeWindows(availability.slots).map(({ day, windows }) => (
                    <li key={day}>
                      <span className="degree-window-day">
                        {l(...dayNames[day])}
                      </span>
                      {windowText(windows, l)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p role="status">
                  {l(
                    "ตารางที่ใช้มีเวลาไม่ครบ จึงยังสรุปช่วงว่างไม่ได้",
                    "Free periods cannot be confirmed until the timetable is complete.",
                  )}
                </p>
              )}
            </section>
          </div>
          <section
            id="course-graph"
            className="degree-card"
            aria-labelledby="degree-course"
          >
            <h2 id="degree-course">
              {l("กราฟความสัมพันธ์รายวิชา", "Course relationship graph")}
            </h2>
            {report.sample && (
              <p className="degree-sample-note">
                {l(
                  report.sample_source
                    ? "ลูกศรอ้างอิงเงื่อนไขตามแผน SKE เกรดเป็นข้อมูลสมมติ"
                    : "กราฟตัวอย่างใช้เกรดและเงื่อนไขสมมติ",
                  report.sample_source
                    ? "The graph shows SKE curriculum requirements with fictional grades."
                    : "The example graph uses fictional grades and requirements.",
                )}
              </p>
            )}
            <label className="degree-select">
              {l("เลือกรายวิชาในแผน", "Select a course in your plan")}
              <select value={selected} onChange={(e) => select(e.target.value)}>
                {report.courses.map((row) => (
                  <option key={row.code} value={row.code}>
                    {row.code} {row.name}
                  </option>
                ))}
              </select>
            </label>
            {course && (
              <>
                <CourseFlow
                  course={course}
                  report={report}
                  select={select}
                  l={l}
                />
                <h3>
                  {l("ผลเช็กเงื่อนไขและเวลา", "Eligibility and timetable fit")}
                </h3>
                <p role="status">
                  <strong>{l(...assessments[fit.status])}</strong>
                </p>
                {fit.related.some((rule) => rule.status === "approval") && (
                  <p>
                    <a href={POLICY} target="_blank" rel="noreferrer">
                      {l(
                        "อ่านข้อบังคับ มก. ข้อ 11.2",
                        "Read KU regulation 11.2",
                      )}
                    </a>
                  </p>
                )}
                {fit.options.length > 0 && (
                  <>
                    <p>
                      {l(
                        "เวลาเรียนอ้างอิงจากแค็ตตาล็อก โปรดตรวจหมู่เรียน ที่นั่ง และสิทธิ์ของภาคที่เลือกใน MyKU",
                        "Section times come from the catalog snapshot. Confirm sections, seats and eligibility for the selected term in MyKU.",
                      )}
                    </p>
                    <ol className="degree-options">
                      {fit.options.map((option, index) => (
                        <li
                          key={option
                            .map(({ section }) => section.section_id)
                            .join("|")}
                        >
                          <ul>
                            {option.map(({ row, section }) => (
                              <li key={row.code}>
                                {row.code} · {l("หมู่", "Section")}{" "}
                                {section.section_code} ·{" "}
                                {meetingsText(section, l)}
                              </li>
                            ))}
                          </ul>
                          {!report.sample &&
                            ["fits", "paired"].includes(fit.status) && (
                              <button
                                type="button"
                                disabled={!timetable.ready || timetable.busy}
                                onClick={() => addOption(option)}
                              >
                                {l(
                                  `เพิ่มชุดที่ ${index + 1} ลงตารางแผน`,
                                  `Add option ${index + 1} to my timetable`,
                                )}
                              </button>
                            )}
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                {save && (
                  <p role="status">
                    {save} ·{" "}
                    <Link to="/timetable">
                      {l("เปิดตารางเรียน", "Open timetable")}
                    </Link>
                  </p>
                )}
              </>
            )}
          </section>
          <DegreeTimeline
            courses={report.courses}
            slots={report.elective_slots}
            onCourse={select}
            courseStates={courseStates}
            assumptions={assumptions}
            impact={impact}
            l={l}
          />
          <DegreeScenarios
            report={report}
            selected={selected}
            assumptions={assumptions}
            impact={impact}
            setAssumptions={setAssumptions}
            onCourse={select}
            l={l}
          />
        </>
      )}
      <section
        id="degree-chat"
        className="degree-card"
        aria-labelledby="degree-chat-heading"
      >
        <h2 id="degree-chat-heading">
          {l("ถามแผนการเรียน", "Ask about your degree plan")}
        </h2>
        {report ? (
          <>
            <div className="degree-actions degree-chat-starters">
              {[
                l("เหลือกี่หน่วยกิต", "How many credits are left?"),
                l("วันไหนยังว่าง", "Which days are free?"),
                l("วิชานี้ลงได้ไหม", "Can I take this course?"),
                l("ถ้าวิชานี้ได้ F จะกระทบอะไร", "What if I fail this course?"),
              ].map((prompt) => (
                <button type="button" key={prompt} onClick={() => ask(prompt)}>
                  {prompt}
                </button>
              ))}
            </div>
            <div
              ref={chatEnd}
              className="degree-chat-log"
              role="log"
              aria-label={l(
                "บทสนทนาเกี่ยวกับแผนการเรียน",
                "Degree plan conversation",
              )}
            >
              {messages.map(({ question: prompt, answer }, index) => (
                <div className="degree-chat-turn" key={index}>
                  <p data-role="question">{prompt}</p>
                  <p>{answer}</p>
                </div>
              ))}
            </div>
            <form
              className="degree-chat-form"
              onSubmit={(e) => {
                e.preventDefault();
                ask(question);
              }}
            >
              <input
                aria-label={l(
                  "คำถามเกี่ยวกับแผนการเรียน",
                  "Degree plan question",
                )}
                value={question}
                placeholder={
                  report.sample_source
                    ? l(
                        "เช่น ถ้าถอนโปรแกรมมิ่ง 1 จะกระทบอะไร",
                        "For example, what if I drop Programming 1?",
                      )
                    : l(
                        "พิมพ์คำถามด้วยชื่อวิชาในแผน",
                        "Ask a question using your course name",
                      )
                }
                maxLength={300}
                onChange={(e) => setQuestion(e.target.value)}
              />
              <button className="primary" disabled={!question.trim()}>
                {l("ส่ง", "Send")}
              </button>
            </form>
          </>
        ) : (
          <p>
            {l(
              "โหลดผลการเรียนหรือเปิดข้อมูลสมมติก่อนถามเกี่ยวกับแผนของคุณ",
              "Load your grades or open a sample plan to ask questions.",
            )}
          </p>
        )}
      </section>
    </main>
  );
}
