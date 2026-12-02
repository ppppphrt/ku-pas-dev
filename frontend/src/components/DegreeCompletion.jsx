import { useState } from "react";

function credits(group, l) {
  return l(
    `นับได้ ${group.earned} / ${group.required} · ขาด ${group.remaining} หน่วยกิต`,
    `Counted ${group.earned} / ${group.required} · ${group.remaining} credits short`,
  );
}

function Subgroups({ groups, l }) {
  if (!groups.length) return null;
  return (
    <ul className="completion-subgroups">
      {groups.map((group) => (
        <li key={group.id}>
          <strong>{group.name}</strong>
          <span>{credits(group, l)}</span>
          <Subgroups groups={group.children} l={l} />
        </li>
      ))}
    </ul>
  );
}

export default function DegreeCompletion({
  report,
  onCourse,
  courseStates,
  l,
}) {
  const [selected, setSelected] = useState("");
  const group =
    report.groups.find(({ id }) => id === selected) ||
    report.groups.find(({ remaining }) => remaining > 0) ||
    report.groups[0];
  const required = report.groups.reduce((sum, row) => sum + row.required, 0);
  const progress = required
    ? Math.min(100, (report.earned / required) * 100)
    : 0;
  const pending =
    group &&
    report.courses.filter(
      (course) =>
        course.state !== "passed" &&
        course.group &&
        (course.group === group.id || course.group.startsWith(`${group.id}.`)),
    );

  return (
    <section
      className="degree-card completion-panel"
      aria-labelledby="degree-completion"
    >
      <h2 id="degree-completion">
        {l("กราฟความครบถ้วนของหลักสูตร", "Curriculum completion graph")}
      </h2>
      <div className="completion-overview">
        <div
          className="completion-ring"
          style={{ "--completed": `${progress}%` }}
        >
          <div>
            <strong>
              {report.earned} / {required}
            </strong>
            <span>{l("หน่วยกิตที่นับได้", "Credits counted")}</span>
          </div>
        </div>
        <p>
          <strong>
            {l(
              `ยังขาด ${report.remaining} หน่วยกิต`,
              `${report.remaining} credits still needed`,
            )}
          </strong>
          <br />
          {l(
            "เลือกหมวดเพื่อดูหน่วยกิตที่ยังขาดและรายวิชาในแผน",
            "Select a group to see its remaining credits and courses.",
          )}
        </p>
      </div>
      <ul className="completion-groups">
        {report.groups.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              aria-pressed={row.id === group?.id}
              aria-controls="degree-group-details"
              className="completion-node"
              onClick={() => setSelected(row.id)}
            >
              <strong>{row.name}</strong>
              <span>{credits(row, l)}</span>
            </button>
          </li>
        ))}
      </ul>
      {group && (
        <div id="degree-group-details" className="completion-details">
          <h3>{group.name}</h3>
          <p>
            {group.remaining
              ? l(
                  `หมวดนี้ยังขาด ${group.remaining} หน่วยกิต`,
                  `This group still needs ${group.remaining} credits.`,
                )
              : l(
                  "หน่วยกิตหมวดนี้ครบตามข้อมูลที่นับได้",
                  "The counted credits meet this group’s requirements.",
                )}
          </p>
          <Subgroups groups={group.children} l={l} />
          {Boolean(pending.length) && (
            <details>
              <summary>
                {l(
                  `รายวิชาในแผนที่ยังไม่ผ่าน ${pending.length} วิชา`,
                  `${pending.length} courses on the plan without a passing grade`,
                )}
              </summary>
              <p>
                {l(
                  "เลือกวิชาเพื่อดูเงื่อนไขของวิชานั้น วิชาเลือกให้นับตามกลุ่มที่หลักสูตรกำหนด",
                  "Select a course to see its requirements. Electives count toward their approved groups.",
                )}
              </p>
              <ul>
                {pending.map((course) => (
                  <li key={course.code}>
                    <a
                      href="#course-graph"
                      onClick={() => onCourse(course.code)}
                    >
                      {course.code} {course.name}
                    </a>
                    {" · "}
                    {l(...courseStates[course.state])}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {report.review_codes.length > 0 && (
        <details>
          <summary>
            {l(
              `${report.review_codes.length} รายวิชาที่ต้องตรวจการนับหน่วยกิต`,
              `${report.review_codes.length} courses need a credit review`,
            )}
          </summary>
          <p>{report.review_codes.join(", ")}</p>
        </details>
      )}
    </section>
  );
}
