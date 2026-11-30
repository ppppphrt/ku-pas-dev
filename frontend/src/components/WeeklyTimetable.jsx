import { useLanguage } from "../hooks/useLanguage";
import { courseColor, DAYS, minutes } from "../utils/timetable";

export default function WeeklyTimetable({
  items,
  conflictCodes = [],
  highlighted = [],
  label,
}) {
  const { t, courseText } = useLanguage();
  const slots = items.flatMap((item) => item.section.time_slots);
  const startHour = Math.min(
    7,
    ...slots.map((slot) => Math.floor(minutes(slot.start) / 60)),
  );
  const endHour = Math.max(
    20,
    ...slots.map((slot) => Math.ceil(minutes(slot.end) / 60)),
  );
  const hours = Array.from(
    {
      length: endHour - startHour,
    },
    (_, index) => index + startHour,
  );
  return (
    <section className="week-wrap" aria-label={label || t("Weekly timetable")}>
      <div className="week">
        <div className="time-axis">
          <div className="day-header">{t("Time")}</div>
          {hours.map((h) => (
            <div
              className="hour"
              key={h}
            >{`${String(h).padStart(2, "0")}:00`}</div>
          ))}
        </div>
        {DAYS.map((day) => (
          <div key={day}>
            <div className="day-header">{t(day)}</div>
            <div
              className="day-column"
              style={{
                height: (endHour - startHour) * 48,
              }}
            >
              {items.flatMap(({ course, section, source }) =>
                section.time_slots
                  .filter((s) => s.day === day)
                  .map((slot, i) => (
                    <div
                      key={`${course.subject_code}-${section.section_id}-${i}`}
                      className={`course-block ${conflictCodes.includes(course.subject_code) ? "conflicting" : ""} ${highlighted.includes(course.subject_code) ? "course-block-proposed" : ""}`}
                      style={{
                        top: (minutes(slot.start) - startHour * 60) * 0.8,
                        height: (minutes(slot.end) - minutes(slot.start)) * 0.8,
                        background: courseColor(course.subject_code),
                      }}
                      title={`${courseText(course, "name")}: ${slot.start}–${slot.end}`}
                    >
                      <strong>{course.subject_code}</strong>
                      <span>
                        {slot.start}–{slot.end}
                      </span>
                      <span>{courseText(course, "name")}</span>
                      <span>
                        {source === "KU-EDU" ? (
                          "KU-EDU"
                        ) : (
                          <>
                            {t("Section ")}
                            {section.section_code}
                          </>
                        )}
                      </span>
                    </div>
                  )),
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
