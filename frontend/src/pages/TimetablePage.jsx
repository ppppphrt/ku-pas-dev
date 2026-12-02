import { useLanguage } from "../hooks/useLanguage";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTimetable } from "../hooks/useTimetable";
import { useAuth } from "../hooks/useAuth";
import { courseColor, creditState } from "../utils/timetable";
import WeeklyTimetable from "../components/WeeklyTimetable";
import GeProgress from "../components/GeProgress";
import Modal from "../components/Modal";
export default function TimetablePage() {
  const [params] = useSearchParams();
  const { t, courseText } = useLanguage();
  const {
    items,
    metadata,
    busy,
    ready,
    error,
    remove,
    clear,
    importDemo,
    registration,
    student,
    verifiedScheduleConflict,
    registeredItems = [],
    conflictCodes = [],
  } = useTimetable();
  const { user, demoStudent } = useAuth();
  const [imported, setImported] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { credits, count, status } = creditState(
    items,
    metadata.min_credits,
    metadata.max_credits,
  );
  return (
    <main id="main" className="container">
      <header className="planner-heading">
        <div>
          <p className="eyebrow">{t("Make room for what matters")}</p>
          <h1>{t("Timetable Planner")}</h1>
          <p>
            {registration ? (
              `KU-EDU · ${registration.academic_year} / ${registration.semester}`
            ) : (
              <>
                {t(metadata.data_source)}
                {metadata.academic_year && metadata.semester
                  ? ` · ${t("Semester")} ${metadata.semester}/${metadata.academic_year}`
                  : t(" · Period unconfirmed")}
              </>
            )}
          </p>
        </div>
        <div className="credit-widget">
          <strong>
            {count}
            {t(" courses")}
          </strong>
          <strong>
            {registeredItems.length ? (
              t("Credits incomplete")
            ) : (
              <>
                {credits}
                {t(" credits")}
              </>
            )}
          </strong>
          <span>{t(status)}</span>
        </div>
      </header>
      <p>
        {metadata.min_credits}–{metadata.max_credits}
        {t(
          " credits: configurable planning range. Confirm your program rules.",
        )}
      </p>
      <p>
        {registeredItems.some((item) => !item.section.schedule_complete)
          ? t("Schedule incomplete")
          : verifiedScheduleConflict
            ? t("Registered and planned classes overlap")
            : items.length
              ? t("Conflict-free timetable")
              : t("No courses selected")}{" "}
        ·{" "}
        {registration
          ? student?.authenticated
            ? t("Registered classes for the selected term")
            : t("KU-EDU timetable saved for this browser session")
          : user
            ? t("Saved to your account")
            : t("Saved in this browser")}
      </p>
      <p>
        <Link to="/degree-plan">{t("Degree progress")}</Link>
      </p>
      {registeredItems.some((item) => !item.section.schedule_complete) && (
        <p className="notice error" role="alert">
          {t(
            "Some registered schedules could not be read. Review the original times or remove these courses before finding GE.",
          )}
        </p>
      )}
      {registration && (
        <p>
          {t(
            "KU-EDU does not provide credits or section numbers. Registered times are used directly; catalog planning data may be from a different semester.",
          )}
        </p>
      )}
      {demoStudent && (
        <section aria-label={t("Sample timetable")}>
          <p>
            {t(
              "Preview a fictional Bangkhen student’s schedule using catalog sections.",
            )}
          </p>
          <button
            className="primary"
            disabled={busy || !ready}
            onClick={async () => {
              setImported(false);
              setImported(await importDemo());
            }}
          >
            {t("Import sample timetable")}
          </button>
          {imported && <p role="status">{t("Sample timetable is ready.")}</p>}
        </section>
      )}
      {ready && items.length > 0 && (
        <p>
          <Link className="button primary" to="/chat?ge=fit">
            {t("Use this timetable to find GE")}
          </Link>
        </p>
      )}
      {params.has("find-ge") && ready && !items.length && (
        <p>
          {t(
            "Add your registered courses and sections from Course Discovery, then return here to find GE.",
          )}
        </p>
      )}
      {!ready && !error && <p role="status">{t("Restoring timetable…")}</p>}
      {error && (
        <p role="alert" className="error">
          {t(error)}
        </p>
      )}
      <div className="planner-body">
        <aside className="selected">
          <h2>{t("Selected courses")}</h2>
          {!items.length && (
            <p>
              {t("Add a section from ")}
              <Link to="/courses">{t("Course Discovery")}</Link>.
            </p>
          )}
          {items.map(({ course, section, source, raw_schedules }) => (
            <article
              key={course.subject_code}
              style={{
                borderLeft: `6px solid ${courseColor(course.subject_code)}`,
              }}
            >
              <h3>
                <Link
                  to={`/courses/${encodeURIComponent(course.subject_code)}`}
                >
                  {courseText(course, "name")}
                </Link>
              </h3>
              <p>
                {course.subject_code}
                {source === "KU-EDU" ? (
                  " · KU-EDU"
                ) : (
                  <>
                    {t(" · Section ")}
                    {section.section_code} · {course.credits}
                    {t(" credits")}
                  </>
                )}
              </p>
              <ul>
                {section.time_slots.map((slot, i) => (
                  <li key={i}>
                    {t(slot.day)} {slot.start}–{slot.end}
                  </li>
                ))}
              </ul>
              {source === "KU-EDU" && !section.schedule_complete && (
                <p>{raw_schedules.join(", ") || t("Not provided")}</p>
              )}
              {!(student?.authenticated && source === "KU-EDU") && (
                <button
                  disabled={busy}
                  onClick={() => remove(course.subject_code)}
                >
                  {t("Remove ")}
                  {course.subject_code}
                </button>
              )}
            </article>
          ))}
          <button
            disabled={busy || (ready && !items.length)}
            onClick={() => setConfirm(true)}
          >
            {t("Clear timetable")}
          </button>
        </aside>
        <WeeklyTimetable items={items} conflictCodes={conflictCodes} />
      </div>
      <GeProgress items={items} />
      {confirm && (
        <Modal title={t("Clear timetable?")} onClose={() => setConfirm(false)}>
          <p>
            {t(
              "This removes every selected section from this saved timetable.",
            )}
          </p>
          <button
            className="danger"
            disabled={busy}
            onClick={async () => {
              if (await clear()) setConfirm(false);
            }}
          >
            {t("Clear all sections")}
          </button>
        </Modal>
      )}
    </main>
  );
}
