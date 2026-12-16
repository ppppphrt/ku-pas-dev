import { useState } from "react";
import { Link } from "react-router-dom";
import { useLanguage } from "../hooks/useLanguage";

export default function SectionSwitches({
  alternatives,
  timetable,
  busy,
  onAdded,
}) {
  const { t, courseText } = useLanguage();
  const [outcome, setOutcome] = useState(null);
  function sectionLabel(section) {
    return `${section.section_code} · ${section.time_slots
      .map(({ day, start, end }) => `${t(day)} ${start}–${end}`)
      .join(" · ")}`;
  }
  return (
    <section
      className="selected"
      aria-label={t("GE options if you switch sections")}
    >
      <h3>{t("GE options if you switch sections")}</h3>
      <p>
        {t(
          "Changes apply to your KU-PAS plan only. Check section availability before registering.",
        )}
      </p>
      {alternatives.map(({ course, section, change }) => {
        const code = course.subject_code;
        const current = timetable.catalogItems.some(
          (item) =>
            item.course.subject_code === change.course.subject_code &&
            item.section.section_id === change.section.section_id,
        );
        return (
          <article className="section-switch" key={code}>
            <h4>
              {courseText(course, "name")} ({code})
            </h4>
            <ul>
              <li>
                {t("Add section ")}
                {sectionLabel(section)}
              </li>
              <li>
                {t("Switch section for ")}
                {courseText(change.course, "name")} (
                {change.course.subject_code})
                <div>
                  {sectionLabel(change.section)} →{" "}
                  {sectionLabel(change.replacement)}
                </div>
              </li>
            </ul>
            <button
              type="button"
              disabled={busy || timetable.busy || !timetable.ready || !current}
              onClick={async () => {
                const saved = await timetable.addPlan(
                  [{ course, section }],
                  change,
                );
                setOutcome({ code, saved });
                if (saved) onAdded?.();
              }}
            >
              {t("Apply section switch and add GE")}
            </button>
            {outcome?.code === code && (
              <p role="status">
                {t(
                  outcome.saved
                    ? "Plan added."
                    : "The plan could not be applied. Check your timetable and search again.",
                )}{" "}
                <Link to="/timetable">{t("Timetable Planner")}</Link>
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
}
