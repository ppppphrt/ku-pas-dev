import { api } from "../services/courseApi";
import { alternativesFor } from "./adviser";
import { command, runCommand, timetableReply } from "./chatActions";
import { dayNames } from "./planAnswer";
import { planSelection, selectionAnswer } from "./planSelection";
import { planPrompt } from "./planConversation";
import { fitsLimits } from "./scheduling";
import { refs } from "./timetable";

// Serialize only ordinal references and time constraints. Courses, transcript,
// grades, enrollment records and pending writes stay in the browser.
export function plannerInput(message, language, last) {
  const { planner, scenario, action } = last || {};
  const choices =
    action?.kind === "choose" ? action.options : scenario?.list || [];
  return {
    message,
    language,
    stage:
      action?.kind === "choose"
        ? "sections"
        : choices.length
          ? "list"
          : planner?.courses?.length
            ? "course"
            : planner
              ? "asking"
              : "idle",
    limits: planner?.limits || {},
    choices: choices.slice(0, 20).map((row, i) => ({
      number: i + 1,
      days: [
        ...new Set(
          (row.section?.time_slots || scenario?.meetings?.[i] || []).map(
            (s) => s.day,
          ),
        ),
      ],
    })),
    selected: (scenario?.selected || [])
      .filter((i) => i < 20)
      .map((i) => i + 1),
  };
}

function limitText(limits, l) {
  const days = (ds) => ds.map((d) => l(...dayNames[d])).join(", ");
  return [
    limits.avoid?.length && l("เว้นวัน", "Avoid ") + days(limits.avoid),
    limits.only?.length && l("เรียนเฉพาะวัน", "Only ") + days(limits.only),
    limits.start && l("เริ่มตั้งแต่ ", "From ") + limits.start,
    limits.end && l("เลิกไม่เกิน ", "Until ") + limits.end,
    limits.credits &&
      l("ไม่เกิน ", "Up to ") + limits.credits + l(" หน่วยกิต", " credits"),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function planFromRecord(
  planner,
  report,
  planned,
  maxCredits,
  l,
  previous,
  indices,
) {
  const { limits } = planner;
  const filterCourse = (c) => ({
    ...c,
    sections: (c.sections || []).filter((s) => fitsLimits(s, limits)),
  });
  const filtered = { ...report, courses: report.courses.map(filterCourse) };
  const current = previous?.list && {
    ...previous,
    list: previous.list.map((course, i) => {
      const row = filterCourse(course);
      const preferred = previous.sectionIds?.[i];
      if (preferred) {
        if (planner.changeSection && indices?.includes(i))
          row.sections = row.sections.filter((s) => s.section_id !== preferred);
        else
          row.sections.sort(
            (a, b) =>
              Number(b.section_id === preferred) -
              Number(a.section_id === preferred),
          );
      }
      return row;
    }),
  };
  const suggestions = indices
    ? []
    : alternativesFor(filtered, planned).filter(
        ({ course }) => course.sections.length || !limitText(limits, l),
      );
  if (
    indices?.some(
      (i) =>
        !current?.list[i]?.sections.length &&
        previous?.list[i]?.sections.length,
    ) ||
    (!indices && !suggestions.length && limitText(limits, l))
  ) {
    return {
      text: l(
        "ยังจัดชุดนี้ให้ตรงกับเวลาที่ขอไม่ได้ครับ อยากผ่อนเงื่อนไขข้อไหนบ้างครับ?",
        "No match within those times. Which constraint could change?",
      ),
      scenario: previous,
      planner,
    };
  }
  const request = indices
    ? { kind: "selection", indices, add: true }
    : { kind: "unfinished", question: "", add: true };
  const result = selectionAnswer(
    request,
    filtered,
    planned,
    current,
    l,
    suggestions,
    Math.min(maxCredits, limits.credits ?? Infinity),
  );
  if (result.scenario) {
    // Restore all sections for later turns that relax the filters.
    const originals = new Map(report.courses.map((c) => [c.code, c]));
    result.scenario = {
      ...result.scenario,
      list: result.scenario.list.map((c) => originals.get(c.code) || c),
    };
  }
  return {
    ...result,
    planner,
    text:
      result.text +
      "\n\n" +
      l("อิงผลก่อนเทอม ", "Grades before term ") +
      report.period.semester +
      "/" +
      report.period.academic_year,
  };
}

// If inference times out, only accept existing unambiguous UI commands.
// Never reinterpret arbitrary prose as a course name or commit a pending write.
function recoverTurn(input, scenario, l) {
  const notice = l(
    "AI ตอบไม่ทันครับ ตอนนี้ใช้ข้อมูลตารางโดยตรง",
    "AI timed out. Using timetable data directly.",
  );
  const fallback = { message: notice, limits: input.limits };
  const cmd = command(input.message, { kind: "collect", action: "plan" });
  const selection = planSelection(input.message, scenario);
  if (
    selection?.kind === "selection" &&
    selection.indices?.length &&
    selection.indices.every((i) => scenario?.list?.[i])
  )
    return {
      ...fallback,
      action: "select",
      indices: selection.indices.map((i) => i + 1),
    };
  if (cmd?.kind === "suggestPlan") return { ...fallback, action: "suggest" };
  if (cmd?.kind === "plan" && /^\d{8}(?:-\d{2})?$/.test(cmd.arg))
    return { ...fallback, action: "lookup", courses: [cmd.arg] };
  let help = l(
    "ส่งรหัสวิชาที่อยากลง หรือพิมพ์ “ช่วยเลือกให้” เพื่อดูวิชาจากแผนได้เลยครับ",
    "Send a course code or type “choose for me” to use your plan.",
  );
  if (input.stage === "opening")
    help = l(
      "มีวิชาที่อยากลงไหมครับ? ส่งรหัสวิชาหรือให้ผมช่วยเลือกจากแผนได้เลย",
      "Do you have a course code, or should I use your degree plan?",
    );
  if (input.choices.length)
    help = l(
      "ยังเก็บรายการเดิมไว้ครับ พิมพ์เลขข้อที่อยากได้ทั้งหมด เช่น 1, 2 หรือส่งคำขอเดิมอีกครั้งได้เลย",
      "I kept your list. Enter the option numbers you want or retry your request.",
    );
  return { ...fallback, action: "ask", message: notice + "\n" + help };
}

export async function plannerReply({
  text,
  language,
  last,
  table,
  report,
  planned,
  accessEnabled,
  l,
  signal,
  required,
}) {
  const input = plannerInput(text, language, last);
  if (input.stage === "idle" && required) input.stage = "opening";
  const previous = last?.planner;
  const keep = {
    scenario: last?.scenario,
    planner: previous || { limits: input.limits },
  };
  const clarify = () => ({
    ...keep,
    text: l(
      "ผมยังไม่แน่ใจว่าอยากปรับส่วนไหนครับ บอกวิชาหรือเวลาที่ต้องการเปลี่ยนอีกนิดได้ไหมครับ?",
      "Which course or time would you like to change?",
    ),
  });
  let decision;
  try {
    ({ data: decision } = await api.post("/chat/planner", input, {
      signal,
      timeout: required ? 55000 : 9000,
    }));
  } catch (error) {
    if (signal?.aborted) return null;
    decision = {
      action: "unavailable",
      failure: {
        reason: error.code === "ECONNABORTED" ? "timeout" : "connection_error",
      },
    };
  }
  if (decision.action === "unavailable") {
    if (decision.engine === "private") return clarify();
    if (!required) return null;
    if (
      !["timeout", "connection_error", "provider_http_error"].includes(
        decision.failure?.reason,
      )
    )
      return clarify();
    decision = recoverTurn(input, last?.scenario, l);
  }
  if (decision.action === "view_timetable") return timetableReply(table, l);
  if (decision.action === "other") return null;
  const { action, indices, limits, message } = decision;
  const planner = {
    ...previous,
    limits,
    changeSection: action === "alternative",
  };
  const finish = async (result) => {
    // Only validated catalog items can become confirmable. Never pass a model
    // object to the write handler, even if a model returns extra fields.
    if (result.action?.plan) {
      const { data } = await api.post(
        "/timetable/validate",
        {
          dataset_version: table.metadata.dataset_version,
          items: refs([...planned, ...result.action.plan]),
        },
        { signal },
      );
      if (data.conflicts.length || data.credit_status === "Exceeded")
        return {
          ...keep,
          planner,
          text: l(
            "ตารางนี้มีเวลาชนหรือเกินเพดานหน่วยกิตครับ ลองเลือกให้น้อยลงได้ไหมครับ?",
            "This combination conflicts or exceeds the credit limit. Try a smaller selection?",
          ),
        };
    }
    return {
      ...result,
      planner,
      text: [message, limitText(limits, l), result.text]
        .filter(Boolean)
        .join("\n\n"),
    };
  };
  if (action === "ask")
    return finish({ ...keep, text: message ? "" : clarify().text });
  if (action === "select" && input.stage === "sections") {
    if (indices.length !== 1) return clarify();
    return finish(
      await runCommand(
        { kind: "select", index: indices[0] - 1 },
        last.action,
        table,
        report,
        l,
        signal,
      ),
    );
  }
  if (
    action === "lookup" ||
    (["adjust", "alternative"].includes(action) && previous?.courses?.length)
  ) {
    const courses = action === "lookup" ? decision.courses : previous.courses;
    planner.courses = courses;
    const queries = courses.map((c) =>
      decision.section && courses.length === 1
        ? c + " หมู่ " + decision.section
        : c,
    );
    const skipSections =
      action === "alternative" ? previous?.sectionIds || [] : [];
    const result = await runCommand(
      {
        kind: "plan",
        arg: queries.join(", "),
        courses: queries,
        limits,
        skipSections,
      },
      null,
      table,
      report,
      l,
      signal,
    );
    planner.sectionIds = result.action?.plan?.map((x) => x.section.section_id);
    return finish(result);
  }
  if (!report) {
    const prompt = planPrompt("จัดตารางวิชาที่ยังไม่ผ่าน", accessEnabled, l);
    return finish({ ...prompt, planPrompt: { ...prompt.planPrompt, planner } });
  }
  const selected =
    action === "select"
      ? indices.map((i) => i - 1)
      : action === "adjust" || action === "alternative"
        ? last?.scenario?.selected
        : null;
  if (selected && !last?.scenario?.list) return clarify();
  delete planner.courses;
  return finish(
    planFromRecord(
      planner,
      report,
      planned,
      table.metadata.max_credits,
      l,
      last?.scenario,
      selected,
    ),
  );
}
