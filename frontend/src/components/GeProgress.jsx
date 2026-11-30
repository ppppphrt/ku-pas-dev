import { useEffect, useState } from "react";
import { useLanguage } from "../hooks/useLanguage";
import { api } from "../services/courseApi";
import {
  allocationOptions,
  competencies,
  coreSkills,
  geCode,
  programSkills,
  progressRows,
  summarizeGe,
} from "../utils/ge";

const sections = {
  land: "Knowledge of the Land",
  language: "One foreign language",
  core: "Part 2 · Core competencies",
  program: "Part 3 · Program competencies",
};
const statuses = {
  verified: "Verified competency data",
  unverified: "GE classification unverified",
  missing: "Course missing from snapshot",
  ambiguous: "Multiple versions · enter the full code",
};

export default function GeProgress({ items }) {
  const { t, courseText } = useLanguage();
  const [open, setOpen] = useState(false);
  const [includePlanned, setIncludePlanned] = useState(true);
  const [previous, setPrevious] = useState("");
  const [required, setRequired] = useState([]);
  const [coreTarget, setCoreTarget] = useState("4");
  const [totalTarget, setTotalTarget] = useState("24");
  const [assigned, setAssigned] = useState({});
  const [lookup, setLookup] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const inputCodes = previous.split(/[\s,;]+/).filter(Boolean);
  const valid = inputCodes.filter((code) => geCode.test(code));
  const rows = progressRows(items, valid, includePlanned);
  const key = rows
    .map(({ code }) => code)
    .filter((code) => geCode.test(code))
    .join(",");
  useEffect(() => {
    if (!open || !key) return;
    const controller = new AbortController();
    api
      .post(
        "/ge/courses",
        { codes: key.split(",") },
        { signal: controller.signal },
      )
      .then(({ data }) => setLookup({ key, attempt, data }))
      .catch(() => {
        if (!controller.signal.aborted)
          setLookup({ key, attempt, error: true });
      });
    return () => controller.abort();
  }, [open, key, attempt]);
  const current =
    lookup?.key === key && lookup.attempt === attempt ? lookup : null;
  const info = new Map(current?.data?.courses.map((row) => [row.code, row]));
  const progress = summarizeGe(info.values(), assigned, required);
  const goal2 = Math.max(4, Number(coreTarget));
  const goalTotal = Math.max(24, Number(totalTarget), 8 + goal2);
  const goal3 = goalTotal - 8 - goal2;

  return (
    <details
      className="selected ge-progress"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("Compare GE courses with the 2567 curriculum")}</summary>
      <p>
        {t(
          "For programs using the original KU GE 2567 structure. Use your program handbook to set the targets. The comparison uses your course list and is a planning estimate.",
        )}
      </p>
      <p>
        <a
          href="https://registrar.ku.ac.th/ge-curr"
          target="_blank"
          rel="noreferrer"
        >
          {t("KU general education requirements")}
        </a>
      </p>
      <div className="ge-progress-settings">
        <label>
          {t("Total GE credit target")}
          <input
            type="number"
            min="24"
            step="1"
            value={totalTarget}
            onChange={(event) => setTotalTarget(event.target.value)}
          />
        </label>
        <label>
          {t("Part 2 credit target")}
          <input
            type="number"
            min="4"
            step="1"
            value={coreTarget}
            onChange={(event) => setCoreTarget(event.target.value)}
          />
        </label>
        <label className="ge-progress-check">
          <input
            type="checkbox"
            checked={includePlanned}
            onChange={(event) => setIncludePlanned(event.target.checked)}
          />
          {t("Include courses in my plan")}
        </label>
      </div>
      <fieldset className="ge-progress-settings">
        <legend>
          {t("Select Part 3 competencies required by your program")}
        </legend>
        {programSkills.map((id) => (
          <label className="ge-progress-check" key={id}>
            <input
              type="checkbox"
              checked={required.includes(id)}
              onChange={(event) =>
                setRequired(
                  event.target.checked
                    ? [...required, id]
                    : required.filter((item) => item !== id),
                )
              }
            />
            {t(competencies[id - 1])}
          </label>
        ))}
      </fieldset>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPrevious(
            new FormData(event.currentTarget).get("previous-ge-courses"),
          );
        }}
        className="ge-progress-settings"
      >
        <label>
          {t("Add codes from earlier semesters")}
          <input
            name="previous-ge-courses"
            placeholder="01001317-67, 01999111-67"
            maxLength={1500}
          />
        </label>
        <button type="submit">{t("Check additional courses")}</button>
      </form>
      {valid.length < inputCodes.length && (
        <p role="status">
          {t("Use an eight-digit course code, with a suffix when available.")}
        </p>
      )}
      {key && !current && <p role="status">{t("Checking GE course data…")}</p>}
      {current?.error && (
        <p role="alert">
          {t("Could not load GE course data.")}{" "}
          <button type="button" onClick={() => setAttempt(attempt + 1)}>
            {t("Retry")}
          </button>
        </p>
      )}
      {current?.data?.status === "unavailable" && (
        <p role="status">
          {t("Verified classification data is currently unavailable.")}
        </p>
      )}
      <div className="ge-progress-grid">
        <Gauge
          title={t("Total GE credits in this comparison")}
          count={progress.total}
          goal={goalTotal}
        />
        <Gauge title={t(sections.land)} count={progress.land} goal={2} />
        <Gauge
          title={t(sections.language)}
          count={progress.language}
          goal={6}
        />
        <Gauge title={t(sections.core)} count={progress.core} goal={goal2}>
          <SkillList ids={coreSkills} covered={progress.covered.core} />
        </Gauge>
        <Gauge
          title={t(sections.program)}
          count={progress.program}
          goal={goal3}
        >
          {required.length ? (
            <SkillList ids={required} covered={progress.covered.program} />
          ) : (
            <p>
              {t("Choose your program’s competencies above to check Part 3.")}
            </p>
          )}
        </Gauge>
      </div>
      <h3>{t("Courses in this comparison")}</h3>
      <p>
        {t(
          "Assign each course to one part. For foreign language, select only approved courses in the same language.",
        )}
      </p>
      {rows.length ? (
        <ul className="ge-course-rows">
          {rows.map(({ code, source, name }) => {
            const row = info.get(code);
            const options = allocationOptions(row, required);
            const knownCode = geCode.test(code);
            return (
              <li key={code}>
                <div>
                  <strong>
                    {(row && courseText(row, "name")) || name || code}
                  </strong>
                  <div>
                    {code} · {t(source)}
                    {row?.credits != null && (
                      <>
                        {" "}
                        · {row.credits}
                        {t(" credits")}
                      </>
                    )}
                    {row && <> · {t(statuses[row.status])}</>}
                    {!knownCode && (
                      <>
                        {" "}
                        ·{" "}
                        {t(
                          "Use an eight-digit course code, with a suffix when available.",
                        )}
                      </>
                    )}
                  </div>
                  {!code.includes("-") && !!row?.matched_codes.length && (
                    <div className="hint">
                      {t("Catalog versions checked")} ·{" "}
                      {row.matched_codes.join(", ")}
                    </div>
                  )}
                  {row?.competencies.length > 0 && (
                    <div>
                      {row.competencies
                        .map((id) => t(competencies[id - 1]))
                        .join(" · ")}
                    </div>
                  )}
                </div>
                {!!options.length && (
                  <label>
                    {t("Count toward")}
                    <select
                      aria-label={`${t("Count toward")} ${code}`}
                      value={
                        options.includes("land")
                          ? "land"
                          : options.includes(assigned[code])
                            ? assigned[code]
                            : ""
                      }
                      disabled={options.includes("land")}
                      onChange={(event) =>
                        setAssigned({ ...assigned, [code]: event.target.value })
                      }
                    >
                      <option value="">{t("Not counted")}</option>
                      {options.map((part) => (
                        <option key={part} value={part}>
                          {t(sections[part])}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>
          {t(
            "Import registrations, add courses to your timetable, or enter course codes above.",
          )}
        </p>
      )}
    </details>
  );
}

function Gauge({ title, count, goal, children }) {
  return (
    <div className="ge-gauge">
      <strong>{title}</strong>
      <span>
        {count} / {goal}
      </span>
      {goal > 0 && (
        <progress aria-label={title} value={Math.min(count, goal)} max={goal} />
      )}
      {children}
    </div>
  );
}

function SkillList({ ids, covered }) {
  const { t } = useLanguage();
  return (
    <ul className="ge-skills">
      {ids.map((id) => (
        <li key={id} className={covered.has(id) ? "covered" : ""}>
          {t(competencies[id - 1])} ·{" "}
          {t(covered.has(id) ? "Covered" : "Still needed")}
        </li>
      ))}
    </ul>
  );
}
