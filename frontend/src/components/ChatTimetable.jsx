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
    slots: section.time_slots.map(({ day, start, end, location }) => ({
      day,
      start,
      end,
      location,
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

export default function ChatTimetable({ items, sources = [] }) {
  const { language, t, courseText } = useLanguage();
  const th = language === "th";
  const [rows] = useState(() => snapshot(items));
  const [origins] = useState(sources);
  const labels = {
    browser: th ? "ตารางทดลองในเบราว์เซอร์นี้" : "Draft in this browser",
    account: th ? "แผนที่บันทึกในบัญชีแอป" : "Draft in app account",
    demo: th ? "ข้อมูลตัวอย่าง" : "Sample data",
    kuedu: th ? "นำเข้าจาก KU-EDU" : "Imported from KU-EDU",
  };
  const [expanded, setExpanded] = useState(false);
  const slots = rows.flatMap((row) =>
    row.slots.map((slot) => ({ ...slot, number: row.number })),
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
  const step = end - start > 10 ? 2 : 1;
  const ticks = Array.from(
    { length: (end - start) / step + 1 },
    (_, i) => start + step * i,
  );
  const shortest = Math.min(
    ...slots.map((s) => (minutes(s.end) - minutes(s.start)) / duration),
  );
  // When an hour is too narrow for a time range, let each class use the row.
  const density =
    shortest < 0.14 ? "agenda" : shortest < 0.16 ? "compact" : "normal";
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
      {!!origins.length && (
        <small>{origins.map((key) => labels[key]).join(" · ")}</small>
      )}
      {!rows.length && (
        <p>{th ? "ตอนนี้ตารางว่างแล้วครับ" : "Your timetable is now empty."}</p>
      )}
      {!!slots.length && (
        <div
          className="chat-week-grid"
          data-density={density}
          style={{ "--tick-width": 100 / (ticks.length - 1) + "%" }}
        >
          <div className="chat-week-hours" aria-hidden="true">
            <span>{th ? "วัน / เวลา" : "Day / Time"}</span>
            <div>
              {ticks.map((hour) => (
                <span key={hour}>{clock(hour)}</span>
              ))}
            </div>
          </div>
          {DAYS.map((day) => {
            const lanes = lanesFor(slots.filter((s) => s.day === day));
            return (
              <div className="chat-week-day" data-day={day} key={day}>
                <div className="chat-week-label">{t(day)}</div>
                <div className="chat-week-track">
                  {lanes.map((lane, index) => (
                    <div className="chat-week-lane" key={index}>
                      {lane.map(
                        ({ start: from, end: to, number, location }, i) => {
                          const row = rows[number - 1];
                          const prev = i
                            ? minutes(lane[i - 1].end)
                            : start * 60;
                          const name = courseText(row.name, "name");
                          return (
                            <div
                              key={number + "-" + from}
                              className="chat-week-slot"
                              style={{
                                "--gap":
                                  ((minutes(from) - prev) / duration) * 100 +
                                  "%",
                                "--span":
                                  ((minutes(to) - minutes(from)) / duration) *
                                    100 +
                                  "%",
                              }}
                            >
                              <div className="chat-week-meta">
                                {name && <span>{row.code.split("-")[0]}</span>}
                                <span>
                                  {from}–{to}
                                </span>
                              </div>
                              <strong>{name || row.code}</strong>
                              {(row.section || location) && (
                                <div className="chat-week-meta">
                                  {location && (
                                    <span>
                                      {th ? "ห้อง " : "Room "}
                                      {location}
                                    </span>
                                  )}
                                  {row.section && (
                                    <span>
                                      {t("Section ")}
                                      {row.section}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        },
                      )}
                    </div>
                  ))}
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
          {(expanded || incomplete) && (
            <ol>
              {rows
                .filter((row) => expanded || !row.slots.length || !row.complete)
                .map((row) => (
                  <li key={row.number}>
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
          )}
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
