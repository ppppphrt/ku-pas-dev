import { useState } from "react";
import {
  curriculumTerms,
  impactText,
  plannedTerm,
  termName,
} from "../utils/degreeScenarios";

function CourseLink({ course, onCourse }) {
  return (
    <a href="#course-graph" onClick={() => onCourse(course.code)}>
      {course.code} {course.name}
    </a>
  );
}

export function DegreeTimeline({
  courses,
  slots,
  onCourse,
  courseStates,
  assumptions,
  impact,
  l,
}) {
  const terms = curriculumTerms(courses, slots);
  const affected = new Set(impact.map(({ course }) => course.code));
  return (
    <section
      id="degree-timeline"
      className="degree-card degree-planning-section"
      aria-labelledby="degree-timeline-heading"
    >
      <h2 id="degree-timeline-heading">
        {l("แผนหลักสูตรตามปีและภาคเรียน", "Curriculum by year and semester")}
      </h2>
      <p>
        {l(
          "ปีและภาคในแผนหลักสูตรดูได้คู่กับผลการเรียนของคุณ กดชื่อวิชาเพื่อเปิดกราฟ",
          "Compare the curriculum’s recommended terms with your recorded results. Select a course to open its graph.",
        )}
      </p>
      <div className="degree-term-grid">
        {terms.map((term) => (
          <details key={term.key} className="degree-term">
            <summary>
              {term.class_year
                ? plannedTerm(term, l)
                : l("แผนไม่ได้ระบุภาค", "No recommended term")}{" "}
              ·{" "}
              {slots
                ? l(
                    `${term.courses.length + term.slots.length} รายการ`,
                    `${term.courses.length + term.slots.length} entries`,
                  )
                : l(
                    `${term.courses.length} วิชา`,
                    `${term.courses.length} courses`,
                  )}
              {slots &&
                term.class_year &&
                ` · ${[...term.courses, ...term.slots].reduce((sum, row) => sum + row.credits, 0)} ${l("หน่วยกิต", "credits")}`}
            </summary>
            <ul>
              {term.courses.map((course) => (
                <li key={course.code}>
                  <CourseLink course={course} onCourse={onCourse} />
                  <span>
                    {l(...courseStates[course.state])}
                    {slots &&
                      ` · ${course.credits} ${l("หน่วยกิต", "credits")}`}
                    {course.grade &&
                      course.state !== "failed" &&
                      ` · ${course.grade}`}
                    {course.grade_period &&
                      ` · ${termName(course.grade_period.semester, l)} ${course.grade_period.academic_year}`}
                  </span>
                  {Object.hasOwn(assumptions, course.code) ? (
                    <strong className="degree-scenario-tag">
                      {l("สมมติ", "Assumed")} {assumptions[course.code]}
                    </strong>
                  ) : (
                    affected.has(course.code) && (
                      <strong className="degree-scenario-tag">
                        {l("อาจได้รับผลกระทบ", "Potentially affected")}
                      </strong>
                    )
                  )}
                </li>
              ))}
              {term.slots.map((slot) => (
                <li key={slot.id}>
                  <strong>{l(slot.name, slot.name_en)}</strong>
                  <span>
                    {l(
                      `เลือก ${slot.credits} หน่วยกิต`,
                      `Choose ${slot.credits} credits`,
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  );
}

export default function DegreeScenarios({
  report,
  selected,
  assumptions,
  impact,
  setAssumptions,
  onCourse,
  l,
}) {
  const eligible = report.courses.filter((course) => course.state !== "passed");
  const [picked, setPicked] = useState("");
  const [grade, setGrade] = useState("F");
  const current =
    picked ||
    eligible.find((course) => course.code === selected)?.code ||
    eligible[0]?.code ||
    "";
  const active = eligible.filter(({ code }) =>
    Object.hasOwn(assumptions, code),
  );

  function add(event) {
    event.preventDefault();
    if (current)
      setAssumptions((previous) => ({ ...previous, [current]: grade }));
  }

  function remove(code) {
    setAssumptions((previous) =>
      Object.fromEntries(
        Object.entries(previous).filter(([key]) => key !== code),
      ),
    );
  }

  return (
    <section
      id="degree-scenario"
      className="degree-card degree-planning-section"
      aria-labelledby="degree-scenario-heading"
    >
      <h2 id="degree-scenario-heading">
        {l(
          "จำลองผลกระทบถ้าได้ F หรือถอน",
          "Simulate a failed or withdrawn course",
        )}
      </h2>
      <p>
        {l(
          "ลองเปลี่ยนผลสมมติของหนึ่งวิชาหรือหลายวิชาในภาคที่เลือก ผลสมมติใช้เฉพาะในรายงานที่เปิดอยู่",
          "Try one or more hypothetical outcomes for the selected term. The scenario applies to the open report.",
        )}
      </p>
      {eligible.length ? (
        <form className="degree-scenario-form" onSubmit={add}>
          <label>
            {l("วิชาที่ต้องการจำลอง", "Course to simulate")}
            <select
              value={current}
              onChange={(event) => setPicked(event.target.value)}
            >
              {eligible.map(({ code, name }) => (
                <option key={code} value={code}>
                  {code} {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {l("ผลสมมติ", "Hypothetical outcome")}
            <select
              value={grade}
              onChange={(event) => setGrade(event.target.value)}
            >
              <option value="F">{l("ได้ F", "Fail (F)")}</option>
              <option value="W">{l("ถอน (W)", "Withdraw (W)")}</option>
            </select>
          </label>
          <button className="primary">{l("จำลองผล", "Simulate")}</button>
        </form>
      ) : (
        <p>
          {l(
            "วิชาในแผนมีผลผ่านครบแล้ว",
            "The plan’s listed courses have passing grades.",
          )}
        </p>
      )}
      {active.length > 0 && (
        <div className="degree-scenario-results" aria-live="polite">
          <div className="degree-report-header">
            <h3>{l("กรณีสมมติที่กำลังดู", "Active assumptions")}</h3>
            <button type="button" onClick={() => setAssumptions({})}>
              {l("ล้างกรณีสมมติ", "Clear assumptions")}
            </button>
          </div>
          <ul className="degree-assumptions">
            {active.map((course) => (
              <li key={course.code}>
                {course.code} {course.name} · {assumptions[course.code]}{" "}
                <button
                  type="button"
                  onClick={() => remove(course.code)}
                  aria-label={l(
                    `เอา ${course.code} ออกจากกรณีสมมติ`,
                    `Remove ${course.code} from the scenario`,
                  )}
                >
                  {l("เอาออก", "Remove")}
                </button>
              </li>
            ))}
          </ul>
          <h3>
            {l(
              `รายวิชาที่อาจได้รับผลกระทบ ${impact.length} วิชา`,
              `${impact.length} potentially affected courses`,
            )}
          </h3>
          {impact.length ? (
            <ul className="degree-impact-list">
              {impact.map(({ course, reasons }) => (
                <li key={course.code}>
                  <CourseLink course={course} onCourse={onCourse} />
                  <ul>
                    {reasons.map((reason) => (
                      <li key={`${reason.source}:${reason.via}:${reason.kind}`}>
                        {impactText(reason, l)}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {l(
                "ไม่พบวิชาที่ยังไม่ผ่านซึ่งเชื่อมกับกรณีนี้ในชุดข้อมูล",
                "The data lists no uncompleted courses linked to this scenario.",
              )}
            </p>
          )}
          <p>
            {l(
              "ผลนี้อ้างอิงเงื่อนไขในแผน ภาคที่ลงได้จริงขึ้นกับการเปิดสอนและการอนุมัติ",
              "These effects use the curriculum rules. Actual timing depends on offerings and approvals.",
            )}
          </p>
        </div>
      )}
    </section>
  );
}
