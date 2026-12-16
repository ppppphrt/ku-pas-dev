import { useState } from "react";
import { useLanguage } from "../hooks/useLanguage";
import { DAYS, minutes } from "../utils/timetable";
import Icon from "./Icon";
import "./ChatTimetable.css";

const clock = (hour) => String(hour).padStart(2, "0") + ":00";

// Only keep display data from this turn. The validated timetable can change later.
function snapshot(items) {
  return items.map(({ course, section, source }, i) => ({
    number: i + 1,
    code: course.subject_code,
    name: {
      subject_name_th: course.subject_name_th,
      subject_name_en: course.subject_name_en,
    },
    credits: course.credits,
    section: source === "KU-EDU" ? null : section.section_code,
    complete: section.schedule_complete,
    slots: section.time_slots.map(({ day, start, end }) => ({
      day,
      start,
      end,
    })),
  }));
}

// Overlapping imported classes get separate lanes so neither one is hidden.
function lanesFor(slots) {
  const lanes = [];
  for (const slot of slots.sort((a, b) => a.start.localeCompare(b.start))) {
    const lane = lanes.find((group) => group.at(-1).end <= slot.start);
    if (lane) lane.push(slot);
    else lanes.push([slot]);
  }
  return lanes;
}

export default function ChatTimetable({ items }) {
  const { language, t, courseText } = useLanguage();
  const th = language === "th";
  const [rows] = useState(() => snapshot(items));
  const [expanded, setExpanded] = useState(false);
  const slots = rows.flatMap((row) =>
    row.slots.map((slot) => ({ ...slot, number: row.number })),
  );
  const days = DAYS.filter(
    (day, i) => i < 5 || slots.some((s) => s.day === day),
  );
  const start = Math.min(
    8,
    ...slots.map((s) => Math.floor(minutes(s.start) / 120) * 2),
  );
  const end = Math.max(
    18,
    ...slots.map((s) => Math.ceil(minutes(s.end) / 120) * 2),
  );
  const duration = (end - start) * 60;
  const ticks = Array.from(
    { length: (end - start) / 2 + 1 },
    (_, i) => start + 2 * i,
  );
  const credits = rows.every((row) => row.credits != null)
    ? rows.reduce((sum, row) => sum + row.credits, 0)
    : null;
  const incomplete = rows.some((row) => !row.complete || !row.slots.length);
  const label = t("Weekly timetable");
  return (
    <figure className="chat-week" aria-label={label}>
      <figcaption>
        <strong>
          <Icon name="calendar" />
          {label}
        </strong>
        <span>
          {rows.length}
          {th ? " วิชา" : rows.length === 1 ? " course" : " courses"}
          {credits != null &&
            rows.length > 0 &&
            " · " +
              credits +
              (th ? " หน่วยกิต" : credits === 1 ? " credit" : " credits")}
        </span>
      </figcaption>
      {!rows.length && (
        <p>{th ? "ตอนนี้ตารางว่างแล้วครับ" : "Your timetable is now empty."}</p>
      )}
      {!!slots.length && (
        <div
          className="chat-week-grid"
          aria-hidden="true"
          style={{ "--tick-width": 100 / (ticks.length - 1) + "%" }}
        >
          <div className="chat-week-hours">
            {ticks.map((hour, i) => (
              <span
                key={hour}
                className={
                  i === 0 ||
                  i === ticks.length - 1 ||
                  i === Math.floor((ticks.length - 1) / 2)
                    ? "major"
                    : i % 2
                      ? "minor"
                      : ""
                }
              >
                {clock(hour)}
              </span>
            ))}
          </div>
          {days.map((day) => {
            const lanes = lanesFor(slots.filter((s) => s.day === day));
            return (
              <div className="chat-week-day" key={day}>
                <span>{t(day)}</span>
                <div
                  className="chat-week-track"
                  style={{ "--lanes": Math.max(1, lanes.length) }}
                >
                  {lanes.map((lane, index) =>
                    lane.map(({ start: from, end: to, number }) => {
                      const row = rows[number - 1];
                      return (
                        <span
                          key={number + "-" + from + "-" + index}
                          className="chat-week-slot"
                          data-color={number % 6}
                          title={
                            courseText(row.name, "name") +
                            " · " +
                            from +
                            "–" +
                            to
                          }
                          style={{
                            left:
                              ((minutes(from) - start * 60) / duration) * 100 +
                              "%",
                            width:
                              ((minutes(to) - minutes(from)) / duration) * 100 +
                              "%",
                            top:
                              "calc(" + index + " * var(--lane-height) + 3px)",
                          }}
                        >
                          <b>{number}</b>
                          <span>
                            {from}–{to}
                          </span>
                        </span>
                      );
                    }),
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {incomplete && (
        <p>
          {th
            ? "บางวิชามีเวลาเรียนไม่ครบ ตารางแสดงเฉพาะคาบที่ทราบเวลา"
            : "Some times are missing. Only known meetings are shown."}
        </p>
      )}
      {!!rows.length && (
        <>
          <ol>
            {rows.map((row) => (
              <li key={row.number}>
                <b aria-hidden="true" data-color={row.number % 6}>
                  {row.number}
                </b>
                <div>
                  {courseText(row.name, "name") || row.code}
                  {expanded && (
                    <>
                      <span>
                        {row.code} ·{" "}
                        {row.section == null
                          ? "KU-EDU"
                          : t("Section ") + row.section}
                      </span>
                      {row.slots.map(({ day, start, end }, i) => (
                        <span key={i}>
                          {t(day)} {start}–{end}
                        </span>
                      ))}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded
              ? th
                ? "ซ่อนรายละเอียด"
                : "Hide details"
              : th
                ? "ดูรหัสวิชา หมู่ และเวลาเรียน"
                : "Course codes, sections and times"}
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="m3 6 5 5 5-5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </>
      )}
    </figure>
  );
}
