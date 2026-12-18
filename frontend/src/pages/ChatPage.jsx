import { planFromRecord, plannerReply } from "../utils/plannerConversation";
import {
  answerContext,
  explanations,
  explainAnswer,
} from "../utils/answerContext";
import { askScope, resolveScope, scopeInput } from "../utils/planScope";
import { planSelection } from "../utils/planSelection";
import { planPrompt, planFollowUp, chatTerm } from "../utils/planConversation";
import ConnectPlan from "../components/ConnectPlan";
import {
  academicIntent,
  advise,
  omittedSubjects,
  sampleRequested,
} from "../utils/adviser";
import { command, runCommand, timetableReply } from "../utils/chatActions";
import { registrationItems } from "../utils/registeredTimetable";
import { competencies } from "../utils/ge";
import SectionSwitches from "../components/SectionSwitches";
import ChatTimetable from "../components/ChatTimetable";
import ChatProgress from "../components/ChatProgress";
import TimetableRecommendations from "../components/TimetableRecommendations";
import Icon from "../components/Icon";
import ChatFeedback from "../components/ChatFeedback";
import { useLanguage } from "../hooks/useLanguage";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import RequiredCourses from "../components/RequiredCourses";
import { DAYS } from "../utils/timetable";
import {
  confirmCourseChoice,
  degreeProgressIntent,
  resolvePlanCourse,
} from "../utils/degreePlan";
import {
  scenarioAnswer,
  scenarioCoursePrompt,
  scenarioIntent,
  scenarioNameReply,
  simulateSetbacks,
} from "../utils/degreeScenarios";
import { chatReplies } from "../services/chatStream";
import { api, errorMessage } from "../services/courseApi";
import { useTimetable } from "../hooks/useTimetable";
const groups = [
  "ภาษากับการสื่อสาร",
  "อยู่ดีมีสุข",
  "ศาสตร์แห่งผู้ประกอบการ",
  "พลเมืองไทยและพลเมืองโลก",
  "สุนทรียศาสตร์",
];
const days = {
  Mon: "จันทร์",
  Tue: "อังคาร",
  Wed: "พุธ",
  Thu: "พฤหัสบดี",
  Fri: "ศุกร์",
  Sat: "เสาร์",
  Sun: "อาทิตย์",
};
const greeting =
  /^(?:(?:สวัสดี|หวัดดี)(?:\s*(?:ครับ|ค่ะ|คะ|จ้า|จ้ะ))?|(?:hi|hello|hey)(?:\s+there)?)[\s.!?…！？]*$/i;
const initial = {
  interest: "",
  exclude_languages: false,
  exclude_english: false,
  verified_ge_only: false,
  curriculum: null,
  group: null,
  competency: null,
  program: null,
  days: [],
  start_time: null,
  end_time: null,
};
const starters = [
  {
    id: "interest",
    example: "สนใจภาษา",
    icon: "chat",
    title: "หาวิชาที่ตรงใจ",
    description: "เริ่มจากสิ่งที่คุณสนใจ",
    prompt:
      "บอกความสนใจมาได้เลยครับ ชอบเรียนเรื่องไหน หรือเวลาว่างชอบทำอะไร? เช่น ทำสวน ถ่ายรูป หรือฝึกภาษาจีน เดี๋ยวผมช่วยหาวิชาที่ตรงใจให้",
  },
  {
    id: "ge",
    example: "สมรรถนะ 67 ด้าน 4",
    icon: "book",
    title: "เก็บวิชา GE ให้ครบ",
    description: "ค้นหาตามกลุ่มหรือสมรรถนะ",
    prompt:
      "กำลังเก็บ GE ตามหลักสูตรปีไหน และอยากเก็บกลุ่มสาระหรือสมรรถนะด้านไหนครับ? เช่น “หลักสูตร 67 สมรรถนะด้าน 4” หรือ “กลุ่มสาระ 64 อยู่ดีมีสุข” ถ้าไม่แน่ใจ บอกปีหลักสูตรก่อนได้ครับ",
  },
  {
    id: "time",
    example: "ว่างวันศุกร์ 09:00-16:00",
    icon: "calendar",
    title: "หาวิชาในเวลาว่าง",
    description: "ให้เวลาเรียนเข้ากับชีวิตคุณ",
    prompt:
      "สะดวกเรียนวันไหนและช่วงกี่โมงครับ? เช่น “ว่างวันศุกร์ 09:00-16:00” ถ้ามีหัวข้อที่สนใจ บอกเพิ่มได้เลยครับ",
  },
  {
    id: "course",
    example: "ค้นหา 01001317",
    icon: "search",
    title: "มีวิชาในใจแล้ว",
    description: "ค้นหาด้วยชื่อหรือรหัสวิชา",
    prompt:
      "ส่งชื่อวิชาภาษาไทย ภาษาอังกฤษ หรือรหัสวิชามาได้เลยครับ ถ้ารู้แค่บางส่วนของชื่อก็พิมพ์มาได้",
  },
];
const planningChoice = {
  id: "plan",
  title: "Plan before registration",
  prompt:
    "Which courses do you need to take? Enter their names or codes below and I’ll help arrange the sections.",
};
const registeredChoice = {
  id: "registered",
  title: "Find GE using my timetable",
};

const addRegisteredChoice = {
  ...registeredChoice,
  id: "add-registered",
  prompt:
    "I don’t see a saved timetable yet. Type the courses you registered for, one per box. Include the section if you know it, for example 01219325-65 section 450.",
};

export default function ChatPage() {
  const timetable = useTimetable();
  return (
    <Conversation
      key={
        String(timetable.student?.authenticated) +
        "-" +
        timetable.student?.revision
      }
      timetable={timetable}
    />
  );
}

function Conversation({ timetable }) {
  const { t, language } = useLanguage();
  const l = (th, en) => (language === "th" ? th : en);
  const report = timetable.student?.plan;
  const [connecting, setConnecting] = useState("");
  const [fitChat, setFitChat] = useState(false);
  const accessEnabled = Boolean(
    timetable.student?.enabled ||
    (timetable.metadata.grade_access_enabled ??
      timetable.metadata.enrollment_enabled),
  );
  const privateItems = report
    ? registrationItems({ ...report.period, courses: report.enrolled })
    : [];
  const registered = report ? privateItems : timetable.registeredItems || [];
  const planned = timetable.catalogItems || timetable.items;
  const effectiveItems = report
    ? [
        ...privateItems,
        ...planned.filter(
          (item) =>
            !privateItems.some(
              (x) =>
                x.course.subject_code.split("-")[0] ===
                item.course.subject_code.split("-")[0],
            ),
        ),
      ]
    : timetable.items;

  const { pathname, search } = useLocation();
  const mode = new URLSearchParams(search).get("ge");
  const geMode = mode === "fit" || mode === "browse" ? mode : null;
  const home = pathname === "/" && !geMode;

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [state, setState] = useState(initial);
  const [starter, setStarter] = useState(null);
  const planning = home && starter?.id === "plan";
  const addingRegistered = home && starter?.id === "add-registered";
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState(() =>
    crypto.randomUUID(),
  );
  const [response, setResponse] = useState(null);
  const hasSearchResultsPanel =
    response &&
    !response.needs_clarification &&
    response.retrieval !== "not-run";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const resultsHeading = useRef(null);
  function showResults() {
    const heading = resultsHeading.current;
    if (!heading) return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "start",
    });
  }
  const scenarioReports = useRef(new Map());
  const scenarioRequest = useRef(null);
  useEffect(() => () => scenarioRequest.current?.abort(), []);
  const transcriptEnd = useRef(null);
  const messageInput = useRef(null);
  useEffect(() => {
    transcriptEnd.current?.scrollIntoView?.({ block: "nearest" });
    if (messages.length) messageInput.current?.focus();
  }, [messages]);

  // Drop all private turns when the plan is disconnected or the session changes.
  function resetChat() {
    scenarioRequest.current?.abort();
    setConnecting("");
    if (report) timetable.student.clearPlan();
    setFitChat(false);
    setState(initial);
    setMessages([]);
    setStarter(null);
    setMessage("");
    setResponse(null);
    setError("");
    setConversationId(crypto.randomUUID());
  }

  function privateReply(text, result, preserve = false) {
    setMessages((old) => [
      ...old.slice(-18),
      { role: "user", text, privatePlan: true },
      {
        role: "assistant",
        id: crypto.randomUUID(),
        privatePlan: true,
        localOnly: true,
        ...result,
      },
    ]);
    if (!preserve) {
      setStarter(null);
      setResponse(null);
    }
    setMessage("");
    setError("");
  }

  function connectReport(data) {
    const result = connecting.planner
      ? planFromRecord(
          connecting.planner,
          data,
          planned,
          timetable.metadata.max_credits,
          l,
        )
      : advise(
          connecting.question,
          data,
          planned,
          null,
          l,
          timetable.metadata.max_credits,
        );
    timetable.student.setPlan(data);
    setMessages((old) => [
      ...old,
      {
        role: "assistant",
        id: crypto.randomUUID(),
        privatePlan: true,
        localOnly: true,
        scope: "curriculum",
        ...result,
      },
    ]);
    setConnecting("");
  }

  async function actionReply(text, cmd, previous) {
    if (cmd.kind === "reset") {
      resetChat();
      return;
    }
    if (cmd.kind === "starter") {
      const choice = starters.find((x) => x.title === cmd.title);
      privateReply(text, { text: t(choice.prompt) });
      setStarter(choice);
      return;
    }
    if (cmd.kind === "pick") {
      const code = response?.results?.[cmd.index]?.course?.subject_code;
      if (!code)
        return privateReply(text, {
          text: l(
            "ขอรหัสวิชาที่ต้องการเพิ่มครับ",
            "Please specify the course code to add.",
          ),
        });
      cmd = { kind: "add", arg: code };
    }
    if (cmd.kind === "competency") {
      privateReply(text, {
        text:
          l(
            "พิมพ์หมายเลขสมรรถนะ 1–8 ได้เลยครับ",
            "Type a competency number from 1 to 8.",
          ) +
          " " +
          competencies.map((c, i) => i + 1 + ". " + t(c)).join(" · "),
      });
      setStarter(starters.find((c) => c.id === "ge"));
      return;
    }
    const controller = new AbortController();
    scenarioRequest.current = controller;
    pending.current = true;
    setBusy(true);
    try {
      const result = await runCommand(
        cmd,
        previous,
        { ...timetable, items: effectiveItems },
        report,
        l,
        controller.signal,
      );
      if (!controller.signal.aborted) privateReply(text, result);
    } catch {
      if (!controller.signal.aborted)
        privateReply(text, {
          text: l(
            "ยังค้นหาหรือบันทึกตารางไม่ได้ครับ ลองใหม่อีกครั้ง",
            "Could not search or save the timetable. Please retry.",
          ),
        });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function begin(choice) {
    setStarter(choice);
    setMessages([
      { role: "user", id: crypto.randomUUID(), text: t(choice.title) },
      { role: "assistant", id: crypto.randomUUID(), text: t(choice.prompt) },
    ]);
  }

  function appendTurn(role, text, showTimetable = false) {
    setMessages((previous) => [
      ...previous.slice(-18),
      {
        role,
        id: crypto.randomUUID(),
        text,
        showTimetable,
        privatePlan: showTimetable,
      },
    ]);
  }

  function showSavedPlan() {
    appendTurn("assistant", t("Added to your timetable."), true);
  }

  async function answerScenario(text, displayText, intent, previous) {
    const l = (th, en) => (language === "th" ? th : en);
    const track = /แลกเปลี่ยน|\bexchange\b/i.test(text)
      ? "exchange"
      : /สหกิจ|\bco-?op\b/i.test(text)
        ? "coop"
        : previous?.track || "coop";
    const controller = new AbortController();
    scenarioRequest.current = controller;
    pending.current = true;
    setBusy(true);
    setMessage("");
    setError("");
    setResponse(null);
    setStarter(null);
    setMessages((old) => [
      ...old.slice(-18),
      { role: "user", text: displayText, privatePlan: true },
    ]);
    let answer;
    let scenario;
    try {
      let report = scenarioReports.current.get(track);
      if (!report) {
        const { data } = await api.post(
          `/degree-plan/demo?track=${track}`,
          {
            academic_year: new Date().getFullYear() + 543,
            semester: 1,
          },
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        report = data;
        scenarioReports.current.set(track, report);
      }
      const choice =
        previous?.choices && !intent.grade
          ? confirmCourseChoice(text, previous.choices)
          : null;
      const { course: named, candidates } = resolvePlanCourse(
        text,
        report.courses,
        previous?.code,
      );
      const course =
        choice ||
        named ||
        (!intent.grade &&
          !candidates.length &&
          /^(?:แล้ว\s*)?(?:ต้อง\s*เรียนเพิ่ม|จะ\s*จบช้า|จะ\s*กระทบอะไร|will i graduate late)/i.test(
            text.trim(),
          ) &&
          previous?.code &&
          report.courses.find(({ code }) => code === previous.code));
      const grade = intent.grade || previous?.grade;
      const delay =
        intent.delay ||
        Boolean(!intent.grade && previous?.choices && previous.delay);
      if (!course || !grade) {
        const choices =
          candidates.length > 1
            ? candidates.slice(0, 6)
            : previous?.choices || [];
        if (grade) scenario = { track, grade, choices, delay };
        answer = scenarioCoursePrompt(choices, l);
      } else if (course.state === "passed") {
        answer = l(
          `ตัวอย่างนี้บันทึกว่า ${course.code} ${course.name} ผ่านแล้ว ลองเลือกวิชาที่ยังไม่ผ่าน หรือเปิดแผนหลักสูตรเพื่อดูผลตามเกรดของคุณครับ`,
          `In this sample, ${course.code} ${course.name} has already been passed. Choose an uncompleted course or open the degree plan for your own grades.`,
        );
      } else {
        scenario = { track, code: course.code, grade };
        const assumptions = { [course.code]: grade };
        const detail = scenarioAnswer(
          assumptions,
          simulateSetbacks(report.courses, assumptions),
          l,
          { delay },
        );
        answer = [
          l(
            `เดโม SKE 2565 · ${report.sample_source.track_th} · เกรดสมมติ`,
            `SKE 2565 demo · ${report.sample_source.track_en} · fictional grades`,
          ),
          `${l(course.name, course.name_en || course.name)} (${course.code})`,
          detail,
        ].join("\n\n");
      }
    } catch {
      if (controller.signal.aborted) return;
      answer = l(
        "โหลดแผนตัวอย่าง SKE ไม่สำเร็จ ลองส่งคำถามอีกครั้งได้ครับ",
        "Could not load the sample SKE plan. Please try the question again.",
      );
    } finally {
      if (!controller.signal.aborted) {
        pending.current = false;
        setBusy(false);
      }
    }
    if (!controller.signal.aborted) {
      setMessages((old) => [
        ...old.slice(-18),
        {
          role: "assistant",
          text: answer,
          privatePlan: true,
          scenario,
          scenarioAnswer: true,
        },
      ]);
    }
  }

  async function send(text = message, displayText = text) {
    if (!text.trim() || pending.current || connecting) return;
    if (/(?:^|[^0-9])[0-9]{10}(?![0-9])|[A-Za-z0-9_-]{40,}/.test(text)) {
      setMessage("");
      setError(
        l(
          "กรอกข้อมูลนี้ในช่องส่วนตัวเท่านั้นครับ ถ้าต้องการเชื่อมผลการเรียน ให้พิมพ์ “ใช้แผนของฉัน”",
          "Use only the private fields for credentials. Type “my plan” to connect your record.",
        ),
      );
      return;
    }
    const last = messages.at(-1);
    const pendingAction =
      last?.action ||
      (planning || addingRegistered
        ? { kind: "collect", action: planning ? "plan" : "add" }
        : null);
    let parsed = command(text, pendingAction);
    // A read must not consume a pending selection or trigger a confirmation.
    if (parsed?.kind === "list") return actionReply(displayText, parsed);
    // A named edit is as explicit as one containing a course code. Neither
    // should be reclassified as a question about the previous answer.
    const edit =
      ["add", "remove"].includes(parsed?.kind) &&
      !/(?:ไหม|มั้ย|หรือเปล่า|หรือยัง|[?？])/.test(text);
    const prior = messages.findLast((turn) => turn.role === "assistant");
    const frame =
      prior && answerContext(prior, timetable, report, effectiveItems);
    const scope =
      !edit &&
      text !== t("Ask about your degree plan") &&
      ![
        "cancel",
        "reset",
        "confirm",
        "pick",
        "select",
        "fit",
        "starter",
        "competency",
      ].includes(parsed?.kind) &&
      scopeInput(text, messages, frame);
    let curriculum = false;
    if (scope) {
      const controller = new AbortController();
      scenarioRequest.current = controller;
      pending.current = true;
      setBusy(true);
      try {
        const meaning = await resolveScope(
          scope,
          timetable.metadata.planner_enabled,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (meaning?.kind === "add") {
          // Resolve the title through the same catalog and confirmation path.
          // Never send a classifier result directly to a write handler.
          parsed = meaning;
        }
        if (explanations.includes(meaning)) {
          const context = {
            ...(frame || { topic: "other", sources: [] }),
            focus: meaning,
          };
          // A question about an answer doesn't consume its options or start a new search.
          return privateReply(
            displayText,
            {
              context,
              text: explainAnswer(context, meaning, l),
              scenario: prior?.scenario,
              planner: prior?.planner,
              planPrompt: prior?.planPrompt,
              action: prior?.action,
              scopeQuestion: prior?.scopeQuestion,
            },
            true,
          );
        }
        if (meaning === "timetable")
          return privateReply(
            displayText,
            timetableReply({ ...timetable, items: effectiveItems }, l),
          );
        const question = scope.question || last?.scopeQuestion || text;
        if (meaning === "clarify")
          return privateReply(displayText, askScope(question, l));
        if (meaning === "curriculum") {
          // Keep the original question for the adviser, not the option number.
          curriculum = true;
          parsed = null;
          text = question;
        }
      } finally {
        pending.current = false;
        setBusy(false);
      }
    }
    if (
      !curriculum &&
      !report &&
      last?.planPrompt &&
      !["add", "remove"].includes(parsed?.kind)
    ) {
      const follow = planFollowUp(last.planPrompt, text, accessEnabled, l);
      if (follow?.sample) {
        const q = last.planPrompt.question;
        if (scenarioIntent(q).grade)
          return answerScenario(q, displayText, scenarioIntent(q), null);
        privateReply(displayText, {
          text: l(
            "ลองเลือกเทอมสำหรับแผนตัวอย่างได้เลยครับ",
            "Choose a term for the sample plan.",
          ),
        });
        setConnecting({
          question: q,
          sample: true,
          planner: last.planPrompt.planner,
        });
        return;
      }
      if (follow) {
        const { connect, ...reply } = follow;
        privateReply(displayText, reply);
        if (connect)
          setConnecting({ ...connect, planner: last.planPrompt.planner });
        return;
      }
    }
    const inPlanner = !!(last?.planner || last?.scenario?.list || planning);
    const schedule = parsed?.kind === "plan" || parsed?.kind === "suggestPlan";
    // Explicit application controls (especially writes) and private academic
    // questions bypass the model. Free-form scheduling turns are model-first.
    const checkPlanner =
      !curriculum &&
      timetable.metadata.planner_enabled &&
      (schedule ||
        (inPlanner && parsed?.kind === "pick") ||
        (!parsed && (inPlanner || (!starter && !geMode && !response)))) &&
      !academicIntent(text) &&
      !sampleRequested(text) &&
      !greeting.test(text.trim()) &&
      !addingRegistered &&
      !last?.scenario?.grade &&
      !last?.scenario?.choices &&
      text !== t("Ask about your degree plan") &&
      !/^เงื่อนไขการค้นหา$|^search filters$/i.test(text.trim());
    const streaming =
      timetable.metadata.chat_stream && typeof ReadableStream !== "undefined";
    const idle = streaming && checkPlanner && !inPlanner && !schedule;
    const askPlanner = (signal, required) =>
      plannerReply({
        text,
        language,
        last,
        table: { ...timetable, items: effectiveItems },
        report,
        planned,
        accessEnabled,
        l,
        signal,
        required,
      });
    if (checkPlanner && !idle) {
      const controller = new AbortController();
      scenarioRequest.current = controller;
      pending.current = true;
      setBusy(true);
      try {
        const result = await askPlanner(
          controller.signal,
          inPlanner || schedule,
        );
        if (controller.signal.aborted) return;
        if (result) return privateReply(displayText, result);
        if (schedule) parsed = null;
      } catch {
        if (!controller.signal.aborted)
          privateReply(displayText, {
            text: l(
              "ผมยังตรวจตารางให้ไม่ได้ครับ ลองส่งคำขออีกครั้งได้ไหมครับ?",
              "I couldn't check the timetable. Could you retry?",
            ),
            planner: last?.planner,
            scenario: last?.scenario,
          });
        return;
      } finally {
        pending.current = false;
        setBusy(false);
      }
    }
    // Keep the student's words on screen. Continue in the private adviser,
    // including when a record must be connected before we can suggest courses.
    if (parsed?.kind === "suggestPlan") {
      text = "จัดตารางวิชาที่ยังไม่ผ่าน " + parsed.term;
    }
    const selection = planSelection(text, last?.scenario);
    const planRequest =
      selection &&
      (report ||
        selection.kind !== "codes" ||
        /เคยถอน|ยังไม่ผ่าน|เคยได้|เกรด/.test(text));
    if (
      planRequest &&
      !selection.add &&
      parsed?.kind === "plan" &&
      pendingAction?.kind === "collect" &&
      pendingAction.action === "plan"
    ) {
      text = "จัดตาราง " + text;
    }
    const explicitPlan =
      curriculum ||
      planRequest ||
      text === t("Ask about your degree plan") ||
      academicIntent(text, last?.scenario) ||
      /^(?:ใช้|เชื่อม)แผนของฉัน/.test(text.trim());
    const cmd =
      planRequest ||
      (explicitPlan &&
        (last?.action?.kind === "collect" || planning || addingRegistered))
        ? null
        : parsed;
    if (/^เงื่อนไขการค้นหา$|^search filters$/i.test(text.trim())) {
      setFiltersOpen(true);
      setMessage("");
      return;
    }
    if (cmd && cmd.kind !== "fit") {
      return actionReply(text, cmd, last?.action);
    }
    if (cmd?.kind === "fit") {
      if (!effectiveItems.length) {
        privateReply(displayText, {
          text: l(
            "ยังไม่มีวิชาในตาราง พิมพ์ชื่อหรือรหัสวิชาที่ลงไว้ แล้วพิมพ์ หา GE ตามตาราง หลังยืนยันครับ",
            "Send a course name or code to start your timetable.",
          ),
          action: { kind: "collect", action: "add" },
        });
        return;
      }
      setFitChat(true);
      text = "แนะนำวิชาตามเงื่อนไข";
    }
    const activeMode = cmd?.kind === "fit" || fitChat ? "fit" : geMode;
    if (!cmd && explicitPlan && report)
      return privateReply(displayText, {
        scope: "curriculum",
        ...advise(
          text,
          report,
          planned,
          last?.scenario,
          l,
          timetable.metadata.max_credits,
        ),
      });
    if (
      !cmd &&
      explicitPlan &&
      !last?.scenario?.track &&
      !sampleRequested(text)
    ) {
      const period = chatTerm(text);
      if (
        accessEnabled &&
        (period.semester || /^ใช้แผนของฉัน/.test(text.trim()))
      ) {
        privateReply(displayText, {
          text: l(
            "เชื่อมผลการเรียนในช่องส่วนตัวด้านล่างได้เลยครับ แล้วผมจะตอบคำถามนี้ต่อให้",
            "Connect your results below and I’ll continue here.",
          ),
        });
        setConnecting({ question: text, ...period });
      } else {
        const prompt = planPrompt(text, accessEnabled, l);
        if (curriculum)
          prompt.text =
            l(
              "ผมช่วยดูได้ว่าในหลักสูตรยังขาดวิชาไหนและควรลงอะไรต่อครับ ",
              "I can check which courses you still need for your degree. ",
            ) + prompt.text;
        privateReply(displayText, prompt);
      }
      return;
    }
    const intent = scenarioIntent(text);
    const progress = degreeProgressIntent(text);
    const previous = messages.at(-1)?.scenario;
    const choosing =
      previous?.choices && confirmCourseChoice(text, previous.choices);
    if (
      !report &&
      (intent.grade ||
        choosing ||
        (!progress &&
          previous &&
          (intent.impact ||
            intent.delay ||
            (previous.choices && scenarioNameReply(text)))))
    ) {
      return answerScenario(text, displayText, intent, previous);
    }
    if (explicitPlan && !sampleRequested(text)) {
      privateReply(displayText, planPrompt(text, accessEnabled, l));
      return;
    }
    if (explicitPlan && sampleRequested(text)) {
      privateReply(displayText, {
        text: l(
          "เลือกเทอมสำหรับแผนตัวอย่างได้เลยครับ",
          "Choose a term for the sample plan.",
        ),
      });
      setConnecting({ question: text, sample: true, ...chatTerm(text) });
      return;
    }
    if (
      !timetable.ready ||
      (activeMode === "fit" &&
        (!effectiveItems.length ||
          registered.some((item) => !item.section.schedule_complete)))
    ) {
      setError(
        l(
          "ยังตรวจเวลาชนไม่ได้ครับ กรุณาตรวจตารางและเวลาเรียนก่อน",
          "Check your timetable and missing class times first.",
        ),
      );
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    setResponse(null);
    const lastTurn = messages.at(-1);
    const retry = lastTurn?.failed && lastTurn.text === displayText;
    const userTurn = {
      role: "user",
      id: retry ? lastTurn.id : crypto.randomUUID(),
      text: displayText,
    };
    setMessages((old) =>
      retry
        ? old.map((entry) => (entry.id === userTurn.id ? userTurn : entry))
        : [...old.slice(-18), userTurn],
    );
    setMessage("");
    const reply = text.trim();
    const isGreeting = greeting.test(reply);
    const geNumber = starter?.id === "ge" && /^[1-8]$/.test(reply);
    const geName =
      starter?.id === "ge" &&
      [...groups, ...competencies].find((name) =>
        [name, t(name)].some(
          (label) => label.toLowerCase() === reply.toLowerCase(),
        ),
      );
    let searchText = geNumber ? `สมรรถนะ 67 ด้าน ${reply}` : geName || text;
    if (starter?.id === "ge" && /^(?:25)?(?:64|67)$/.test(reply))
      searchText = `หลักสูตร ${reply}`;
    if (
      !isGreeting &&
      starter?.id === "interest" &&
      !/สนใจ|อยาก|interested|\b(search|find|want)\b/i.test(text)
    )
      searchText = `สนใจ ${reply}`;
    if (
      !isGreeting &&
      starter?.id === "course" &&
      !/^(ค้นหา|ขอดู|find\b|search\b)/i.test(reply)
    )
      searchText = `ค้นหา ${reply}`;

    let answerShown = false;
    try {
      const requestBody = {
        message: searchText.length <= 1000 ? searchText : text,
        conversation_id: conversationId,
        language,
        history: messages
          .filter((entry) => !entry.failed && !entry.privatePlan)
          .slice(-12)
          .map(({ role, text }) => ({
            role,
            content: text.slice(0, 5000),
          })),
        state,
        dataset_version: timetable.metadata.dataset_version,
        items: (timetable.catalogItems || timetable.items).map(
          ({ course, section }) => ({
            subject_code: course.subject_code,
            section_id: section.section_id,
          }),
        ),
        ...(report ? { omit_course_bases: omittedSubjects(report) } : {}),
        registered_schedule_complete: registered.every(
          ({ section }) => section.schedule_complete,
        ),
        occupied_slots: registered.flatMap(({ section }) =>
          section.time_slots.map(({ day, start, end }) => ({
            day,
            start,
            end,
          })),
        ),
        registered_course_codes: registered.map(
          ({ course }) => course.subject_code,
        ),
      };
      const assistantId = crypto.randomUUID();
      for await (const data of chatReplies(
        requestBody,
        activeMode,
        streaming,
        idle,
      )) {
        if (data.view_timetable) {
          setMessages((old) => old.filter((entry) => entry.id !== userTurn.id));
          return privateReply(
            displayText,
            timetableReply({ ...timetable, items: effectiveItems }, l),
          );
        }
        if (data.planner_required) {
          const controller = new AbortController();
          scenarioRequest.current = controller;
          const reply = await askPlanner(controller.signal, true);
          if (controller.signal.aborted) return;
          setMessages((old) => old.filter((entry) => entry.id !== userTurn.id));
          return privateReply(
            displayText,
            reply || {
              text: l(
                "ได้ครับ อยากให้ช่วยเลือกวิชาหรือมีวิชาในใจแล้วครับ?",
                "Do you have courses in mind or should I help choose?",
              ),
              planner: { limits: {} },
            },
          );
        }
        if (data.degree_plan_required) {
          const answer = report
            ? advise(
                text,
                report,
                planned,
                last?.scenario,
                l,
                timetable.metadata.max_credits,
              )
            : planPrompt(text, accessEnabled, l);
          setMessages((old) => [
            ...old.map((entry) =>
              entry.id === userTurn.id
                ? { ...entry, privatePlan: true }
                : entry,
            ),
            {
              role: "assistant",
              localOnly: true,
              privatePlan: true,
              ...answer,
            },
          ]);
          setStarter(null);
          setResponse(null);
          return;
        }
        const assistant = {
          role: "assistant",
          id: assistantId,
          text: data.message,
          feedbackReceipt: data.feedback_receipt,
          results: data.needs_clarification ? [] : data.results,
          showCourseTimes: data.show_course_times,
        };
        setMessages((old) =>
          old.some((entry) => entry.id === assistantId)
            ? old.map((entry) => (entry.id === assistantId ? assistant : entry))
            : [...old, assistant],
        );
        setResponse(data);
        setState(data.state);
        answerShown = true;
        setStarter(null);
      }
    } catch (e) {
      if (answerShown) {
        setResponse((old) => ({ ...old, answer_pending: false }));
      } else {
        setMessages((old) =>
          old.map((entry) =>
            entry.id === userTurn.id ? { ...entry, failed: true } : entry,
          ),
        );
        setMessage(text);
      }
      setError(errorMessage(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function update(key, value) {
    setState((old) => ({
      ...old,
      [key]: value,
    }));
  }
  if (
    geMode === "fit" &&
    registered.some((item) => !item.section.schedule_complete)
  )
    return (
      <main id="main" className="container">
        <p role="alert">
          {t(
            "Some registered schedules could not be read. Review the original times or remove these courses before finding GE.",
          )}
        </p>
        <Link to="/timetable">{t("Timetable Planner")}</Link>
      </main>
    );
  if (geMode === "fit" && timetable.ready && !effectiveItems.length)
    return (
      <main id="main" className="container">
        <h1>{t("Find GE around your timetable")}</h1>
        <p>
          {t("Add your existing sections before searching for GE that fits.")}
        </p>
        <Link to="/timetable?find-ge=1">{t("Timetable Planner")}</Link>
      </main>
    );

  return (
    <main
      id="main"
      className={`container chat-page ${messages.length ? "chat-active" : "chat-welcome"}`}
      lang={language}
    >
      <header className="chat-toolbar">
        <div className="chat-identity">
          <Icon name="chat" />
          <strong>Chat GE</strong>
          <span>{t("ผู้ช่วยค้นหารายวิชา")}</span>
        </div>
        <div className="chat-tools">
          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="chat-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <Icon name="filter" />
            {t("เงื่อนไขการค้นหา")}
          </button>
          <Link to="/timetable">
            <Icon name="calendar" />
            {t("ตารางของฉัน")}
            <span className="chat-count">{timetable.items.length}</span>
          </Link>
        </div>
      </header>
      <div className={`chat-layout ${filtersOpen ? "chat-filters-open" : ""}`}>
        <aside id="chat-filters" className="chat-sidebar" hidden={!filtersOpen}>
          <h2>{t("เงื่อนไขที่คุยกัน")}</h2>
          <p>{t("พิมพ์เปลี่ยนในแชท หรือปรับตรงนี้แล้วกดค้นหา")}</p>
          <label>
            {t("ความสนใจ / รหัสวิชา")}
            <input
              value={state.interest}
              maxLength={200}
              onChange={(e) => update("interest", e.target.value)}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={Boolean(state.verified_ge_only)}
              onChange={(e) => update("verified_ge_only", e.target.checked)}
            />
            {t("เฉพาะวิชาที่รับรอง GE แล้ว")}
          </label>
          <label>
            <input
              type="checkbox"
              checked={Boolean(state.exclude_languages)}
              onChange={(e) => update("exclude_languages", e.target.checked)}
            />
            {t("Exclude language courses")}
          </label>
          <label>
            <input
              type="checkbox"
              checked={Boolean(state.exclude_english)}
              onChange={(e) => update("exclude_english", e.target.checked)}
            />
            {t("Exclude English courses")}
          </label>
          <p className="hint">
            {t(
              "ค้นหาทุกรายวิชาใน catalog บางเขนเป็นค่าเริ่มต้น สถานะ GE แสดงแยกในแต่ละวิชา",
            )}
          </p>
          <label>
            {t("รูปแบบ GE")}
            <select
              value={state.curriculum || ""}
              onChange={(e) =>
                setState((old) => ({
                  ...old,
                  curriculum: e.target.value || null,
                  group: null,
                  competency: null,
                }))
              }
            >
              <option value="">{t("ไม่จำกัดกลุ่ม GE")}</option>
              <option value="64">{t("กลุ่มสาระ 64")}</option>
              <option value="67">{t("สมรรถนะ 67")}</option>
            </select>
          </label>
          {state.curriculum === "64" && (
            <label>
              {t("กลุ่มสาระ")}
              <select
                value={state.group || ""}
                onChange={(e) => update("group", e.target.value || null)}
              >
                <option value="">{t("ทุกกลุ่ม")}</option>
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {t(g)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {state.curriculum === "67" && (
            <label>
              {t("สมรรถนะ")}
              <select
                value={state.competency || ""}
                onChange={(e) =>
                  update("competency", Number(e.target.value) || null)
                }
              >
                <option value="">{t("ทุกสมรรถนะ")}</option>
                {competencies.map((name, i) => (
                  <option key={t(name)} value={i + 1}>
                    {i + 1} · {t(name)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t("ประเภทนิสิต")}
            <select
              value={state.program || ""}
              onChange={(e) => update("program", e.target.value || null)}
            >
              <option value="">{t("ยังไม่ระบุ")}</option>
              <option value="regular">{t("ภาคปกติ")}</option>
              <option value="special">{t("ภาคพิเศษ")}</option>
            </select>
          </label>
          <fieldset>
            <legend>{t("วันที่ว่าง (ทุกคาบต้องอยู่ในวันที่เลือก)")}</legend>
            <div className="chat-days">
              {Object.entries(days).map(([code, name]) => (
                <label key={code}>
                  <input
                    type="checkbox"
                    checked={state.days.includes(code)}
                    onChange={(e) =>
                      update(
                        "days",
                        e.target.checked
                          ? [...state.days, code]
                          : state.days.filter((d) => d !== code),
                      )
                    }
                  />
                  {t(name)}
                </label>
              ))}
            </div>
            <small>{t("ไม่เลือก = ทุกวัน")}</small>
          </fieldset>
          <div className="chat-times">
            <label>
              {t("เริ่ม")}
              <input
                type="time"
                value={state.start_time || ""}
                onChange={(e) => update("start_time", e.target.value || null)}
              />
            </label>
            <label>
              {t("สิ้นสุด")}
              <input
                type="time"
                value={state.end_time || ""}
                onChange={(e) => update("end_time", e.target.value || null)}
              />
            </label>
          </div>
          <button
            className="primary"
            disabled={busy || !timetable.ready || planning || addingRegistered}
            onClick={() => send("แนะนำวิชาตามเงื่อนไข")}
          >
            {t("ค้นหาตามเงื่อนไข")}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              resetChat();
            }}
          >
            {t("เริ่มบทสนทนาใหม่")}
          </button>
          <p className="hint">
            {t("สมรรถนะ GE 67 อ้างอิงจากทะเบียนรายวิชา gened.xlsx")}
          </p>
        </aside>
        <section
          className="chat-conversation"
          aria-label={t("บทสนทนาค้นหา GE")}
        >
          {report && (
            <div className="plan-status">
              <div>
                <strong>
                  {report.sample
                    ? l(
                        "แผนตัวอย่าง · เกรดสมมติ",
                        "Sample plan · fictional grades",
                      )
                    : l("เชื่อมผลการเรียนแล้ว", "Academic record connected")}
                </strong>
                <div>
                  {report.program} · {l("เทอม ", "Term ")}
                  {report.period.semester}/{report.period.academic_year}
                </div>
                <div>
                  {l("ผ่านแล้ว ", "Passed ")}
                  {report.completed_bases?.length ??
                    report.courses.filter((c) => c.state === "passed").length}
                  {l(" วิชา · ลงไว้ ", " courses · enrolled ")}
                  {report.enrolled.length}
                  {l(" วิชา", " courses")}
                  {Number.isFinite(report.remaining) &&
                    l(
                      " · เหลือตามแผน " + report.remaining + " หน่วยกิต",
                      " · " + report.remaining + " credits remaining",
                    )}
                </div>
                {report.prerequisites_unavailable && (
                  <p role="status">
                    {l(
                      "ใช้เกรดและแผนจริง · ยังตรวจวิชาบังคับก่อนและวิชาเรียนควบไม่ได้ กรุณาเช็กสิทธิ์ใน MyKU",
                      "Using your academic record. Prerequisites and corequisites are unavailable. Check eligibility in MyKU.",
                    )}
                  </p>
                )}
                {(report.review_codes?.length > 0 ||
                  (report.requirements_incomplete &&
                    !report.prerequisites_unavailable)) && (
                  <small>
                    {l(
                      "บางวิชาต้องตรวจสอบกับหลักสูตรเพิ่มเติม",
                      "Some requirements need review.",
                    )}
                  </small>
                )}
              </div>
              <button onClick={resetChat}>
                {report.sample
                  ? l("ออกจากตัวอย่าง", "Exit sample")
                  : l("ล้างข้อมูลส่วนตัว", "Clear private data")}
              </button>
            </div>
          )}
          {!messages.length && !connecting && (
            <div className="chat-intro">
              <div className="chat-avatar">
                <Icon name="book" />
                <span aria-hidden="true">✦</span>
              </div>
              {geMode && <Link to="/">{t("Back to choices")}</Link>}
              <h1>
                {report
                  ? l("เทอมนี้วางแผนยังไงดี", "Plan your semester")
                  : t("หาวิชาที่ใช่ ในเวลาที่ชอบ")}
              </h1>
              {report ? (
                <button
                  className="primary"
                  onClick={() =>
                    send(
                      l("เทอมนี้ควรลงอะไรดี", "What should I take this term?"),
                    )
                  }
                >
                  {l("แนะนำวิชาที่ยังขาด", "Suggest courses I still need")}
                </button>
              ) : (
                <Link className="button" to="/login">
                  {l(
                    "เข้าสู่ระบบเพื่อดูแผนของฉัน",
                    "Sign in for personal advice",
                  )}
                </Link>
              )}
              <p>
                {t(
                  "เล่าความสนใจของคุณ แล้วให้ Chat GE ช่วยค้นหาและวางแผนตารางเรียน",
                )}
              </p>
            </div>
          )}
          {messages.length > 0 && (
            <div className="chat-session-heading">
              <h1>{t("คุยเพื่อหาวิชาที่ใช่")}</h1>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  resetChat();
                  messageInput.current?.focus();
                }}
              >
                {t("เริ่มบทสนทนาใหม่")}
              </button>
            </div>
          )}
          {response &&
            (hasSearchResultsPanel ||
              response.needs_clarification ||
              response.llm_failure) &&
            !busy && (
              <p className="hint" role="status">
                {response.llm_failure ||
                response.engine === "local-rules-fallback"
                  ? t("LLM ไม่พร้อม · ใช้การค้นหาสำรอง")
                  : response.needs_clarification
                    ? t("ขอรายละเอียดเพิ่มเติม")
                    : response.engine === "ollama"
                      ? t("AI บนเครื่อง · Ollama")
                      : response.engine === "llm-api"
                        ? t("ผู้ช่วยแนะนำรายวิชา")
                        : response.engine === "local-rules-fast"
                          ? t("ค้นหาจากข้อมูลรายวิชา")
                          : t("โหมดค้นหาตามกฎ · ยังไม่ได้เปิด LLM")}
              </p>
            )}
          {response?.results?.length > 0 && !busy && (
            <p className="hint">
              {language === "th"
                ? "ก่อนลงทะเบียน โปรดตรวจหมู่เรียน ที่นั่งว่าง และสิทธิ์ของเทอมนี้ใน MyKU"
                : "Check this term’s sections, seats and registration eligibility in MyKU."}
            </p>
          )}
          {response?.search_context &&
            !response.needs_clarification &&
            !busy && (
              <p className="hint" role="status">
                {t("คำค้นปัจจุบัน:")}{" "}
                {response.search_context.interest || t("ทุกความสนใจ")}
                {" · "}
                {t(
                  response.search_context.scope === "verified-ge"
                    ? "เฉพาะวิชาที่รับรอง GE แล้ว"
                    : response.search_context.scope === "ge"
                      ? "GE records in Bangkhen"
                      : "catalog บางเขน",
                )}
                {" · "}
                {response.search_context.days
                  .map((day) => t(days[day]))
                  .join(", ") || t("ทุกวัน")}
                {" · "}
                {response.search_context.start_time ||
                response.search_context.end_time
                  ? `${response.search_context.start_time || "00:00"}–${response.search_context.end_time || "24:00"}`
                  : t("Any time")}
                {response.search_context.exclude_languages && (
                  <>
                    {" · "}
                    {t("Exclude language courses")}
                  </>
                )}
                {response.search_context.exclude_english &&
                  !response.search_context.exclude_languages && (
                    <>
                      {" · "}
                      {t("Exclude English courses")}
                    </>
                  )}
              </p>
            )}
          {hasSearchResultsPanel && (
            <div className="chat-result-jump">
              <span role="status">
                {busy && !response.answer_pending
                  ? t("กำลังค้นหา…")
                  : t("ผลการค้นหาล่าสุด")}
              </span>
              <button
                type="button"
                onClick={showResults}
                disabled={busy && !response.answer_pending}
              >
                {t("View results")} <span aria-hidden="true">↓</span>
              </button>
            </div>
          )}
          <div
            className="chat-transcript"
            role="log"
            aria-label={t("ข้อความสนทนา")}
            aria-live="polite"
          >
            {home && !messages.length && !connecting && (
              <div className="chat-turn assistant">
                <p className="chat-bubble assistant">
                  {t("What would you like help with today?")}
                </p>
              </div>
            )}
            {messages.map((entry, i) => (
              <div className={`chat-turn ${entry.role}`} key={entry.id || i}>
                {entry.role === "assistant" && entry.privatePlan ? (
                  <div className="chat-bubble assistant chat-listed-answer">
                    <p
                      className={
                        entry.scenarioAnswer || entry.localOnly
                          ? "chat-scenario-answer"
                          : undefined
                      }
                    >
                      {entry.text}
                    </p>
                  </div>
                ) : entry.results?.length ? (
                  <div className="chat-bubble assistant chat-listed-answer">
                    {!(
                      response?.answer_pending && i === messages.length - 1
                    ) && <p>{entry.text}</p>}
                    <ChatCourseList
                      results={entry.results}
                      showTimes={entry.showCourseTimes}
                    />
                  </div>
                ) : (
                  <p className={`chat-bubble ${entry.role}`}>{entry.text}</p>
                )}
                {entry.showTimetable && (
                  <ChatTimetable
                    items={effectiveItems}
                    sources={
                      answerContext(entry, timetable, report, effectiveItems)
                        .sources
                    }
                  />
                )}
                {entry.role === "assistant" && (
                  <ChatFeedback receipt={entry.feedbackReceipt} />
                )}
              </div>
            ))}
            {busy && (
              <ChatProgress
                key={response?.answer_pending ? "explanation" : "search"}
                phase={response?.answer_pending ? "explanation" : "search"}
              />
            )}
            <div ref={transcriptEnd} />
          </div>
          {home && !messages.length && !connecting && (
            <div
              className="chat-competency-choices"
              role="group"
              aria-label={t("Chat shortcuts")}
            >
              <button type="button" onClick={() => begin(planningChoice)}>
                {t(planningChoice.title)}
              </button>
              <button
                type="button"
                disabled={!timetable.ready}
                onClick={() =>
                  begin(
                    timetable.items.length
                      ? {
                          ...registeredChoice,
                          prompt:
                            "Your timetable is ready. Use it to find GE that fits.",
                        }
                      : addRegisteredChoice,
                  )
                }
              >
                {t(registeredChoice.title)}
              </button>
              <button
                type="button"
                onClick={() =>
                  begin({
                    ...starters.find(({ id }) => id === "ge"),
                    title: "Browse GE by competency",
                    prompt:
                      "Which competency would you like to explore? Pick one below.",
                  })
                }
              >
                {t("Browse GE by competency")}
              </button>
              <button
                type="button"
                onClick={() => send(t("Ask about your degree plan"))}
              >
                {t("Ask about your degree plan")}
              </button>
            </div>
          )}
          {home && (starter?.id === "registered" || addingRegistered) && (
            <div className="chat-competency-choices">
              {timetable.items.length > 0 && (
                <Link className="button primary" to="/chat?ge=fit">
                  {t("Use this timetable to find GE")}
                </Link>
              )}
              <Link className="button" to="/timetable?find-ge=1">
                {t("Timetable Planner")}
              </Link>
            </div>
          )}
          {(planning || addingRegistered) && (
            <RequiredCourses
              key={starter.id}
              timetable={timetable}
              onSubmitted={
                addingRegistered
                  ? (text) => appendTurn("user", text)
                  : undefined
              }
              onAdded={
                addingRegistered
                  ? (items) =>
                      appendTurn(
                        "assistant",
                        `${t("Added to your timetable.")} ${items
                          .map(
                            ({ course, section }) =>
                              `${course.subject_code} · ${t("Section ")}${section.section_code}`,
                          )
                          .join(", ")}`,
                        true,
                      )
                  : undefined
              }
              onBack={() => {
                setStarter(null);
                setMessages([]);
              }}
            />
          )}
          {starter?.id === "ge" && !busy && (
            <div
              className="chat-competency-choices"
              role="group"
              aria-label={t("สมรรถนะ 67")}
            >
              {competencies.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => send(name, t(name))}
                >
                  {t(name)}
                </button>
              ))}
            </div>
          )}
          {!messages.length && !connecting && geMode === "fit" && (
            <details className="chat-starters" open>
              <summary>
                {t("Free time in your saved timetable (08:00–20:00)")}
              </summary>
              <ul>
                {DAYS.map((day) => {
                  const slots = timetable.items
                    .flatMap(({ section }) => section.time_slots)
                    .filter((slot) => slot.day === day)
                    .sort((a, b) => a.start.localeCompare(b.start));
                  let cursor = "08:00";
                  const gaps = [];
                  for (const { start, end } of slots) {
                    if (start >= "20:00") break;
                    if (start > cursor) gaps.push(`${cursor}–${start}`);
                    if (end > cursor) cursor = end;
                  }
                  if (cursor < "20:00") gaps.push(`${cursor}–20:00`);
                  return (
                    <li key={day}>
                      {t(day)} ·{" "}
                      {gaps.length ? gaps.join(", ") : t("No free time")}
                    </li>
                  );
                })}
              </ul>
              <p>
                {t(
                  "Tell the chat what interests you and any days or times to avoid.",
                )}
              </p>
            </details>
          )}
          {!home && !messages.length && !connecting && (
            <div className="chat-starters">
              <p className="chat-starters-caption">
                {t("เริ่มต้นจากคำถามเหล่านี้")}
              </p>
              <div className="chat-starter-grid">
                {starters.map((choice) => (
                  <button
                    key={choice.id}
                    aria-label={t(choice.title)}
                    disabled={busy}
                    onClick={() => begin(choice)}
                  >
                    <span className={`starter-icon starter-${choice.icon}`}>
                      <Icon name={choice.icon} />
                    </span>
                    <strong>{t(choice.title)}</strong>
                    <span>{t(choice.description)}</span>
                    <span className="starter-prompt">
                      {t(choice.example)} <Icon name="arrow" />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {connecting && (
            <ConnectPlan
              student={timetable.student}
              period={connecting}
              sample={connecting.sample}
              controllerRef={scenarioRequest}
              onLoad={connectReport}
              cancel={() => {
                scenarioRequest.current?.abort();
                setConnecting("");
                setMessages((old) => [
                  ...old,
                  {
                    role: "assistant",
                    privatePlan: true,
                    localOnly: true,
                    text: l(
                      "ยกเลิกการเชื่อมแล้วครับ คุยต่อได้เลย",
                      "Connection cancelled. We can keep chatting.",
                    ),
                  },
                ]);
              }}
              l={l}
            />
          )}
          {!connecting && (
            <form
              className="chat-compose"
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              <label className="sr-only" htmlFor="chat-message">
                {t("ถามเรื่องรายวิชา GE")}
              </label>
              <div>
                <input
                  id="chat-message"
                  ref={messageInput}
                  value={message}
                  maxLength={1000}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={t(
                    starter?.example ||
                      "เช่น สนใจธุรกิจ ว่างวันพุธ 09:00-16:00",
                  )}
                  disabled={busy && !response?.answer_pending}
                />
                <button
                  className="primary chat-send"
                  aria-label={busy ? t("กำลังค้นหา…") : t("ส่งข้อความ")}
                  disabled={busy || !message.trim() || !timetable.ready}
                >
                  <Icon name="arrow" />
                </button>
              </div>
            </form>
          )}
          <p className="chat-footnote">
            {t("อ้างอิงข้อมูลรายวิชา · ยังไม่ยืนยันภาคเรียนปัจจุบัน")}
          </p>
          {error && (
            <p className="error" role="alert">
              {t(error)}
              {t(" · ลองส่งคำถามอีกครั้ง")}
            </p>
          )}
          {hasSearchResultsPanel && (
            <section
              aria-label={t("ผลการค้นหาล่าสุด")}
              aria-busy={busy}
              className="chat-results"
            >
              <h2
                ref={resultsHeading}
                tabIndex={-1}
                className="chat-results-heading"
              >
                {t(
                  response.results.length
                    ? "Recommended courses"
                    : "ผลการค้นหาล่าสุด",
                )}
              </h2>
              {response.results.length === 0 &&
                !response.alternatives?.length && (
                  <p className="empty">
                    {response.search_diagnosis?.message ||
                      t(
                        "No courses found. Try changing your interests or filters.",
                      )}
                  </p>
                )}
              {response.results.length > 0 && (
                <TimetableRecommendations
                  onAdded={showSavedPlan}
                  key={response.results
                    .map(({ course }) => course.subject_code)
                    .join("|")}
                  results={response.results}
                  target={response.state?.competency}
                  competencies={competencies}
                  timetable={timetable}
                  busy={busy && !response.answer_pending}
                />
              )}
              {!!response.alternatives?.length && (
                <SectionSwitches
                  onAdded={showSavedPlan}
                  alternatives={response.alternatives}
                  timetable={timetable}
                  busy={busy}
                />
              )}
              {response.results.map((result) => (
                <ChatCourse
                  key={result.course.subject_code}
                  result={result}
                  timetable={timetable}
                  busy={busy}
                  onAdded={(course, section) =>
                    appendTurn(
                      "assistant",
                      t(
                        `เพิ่ม ${course.subject_code} หมู่ ${section.section_code} ลงตารางแล้ว`,
                      ),
                      true,
                    )
                  }
                />
              ))}
            </section>
          )}
        </section>
      </div>
    </main>
  );
}
function ChatCourseList({ results, showTimes }) {
  const { t, courseText } = useLanguage();
  return (
    <ul className="chat-answer-courses" aria-label={t("Matching courses")}>
      {results.map(({ course, sections }) => {
        const options = new Map();
        for (const { section } of sections) {
          if (!section.schedule_complete || !section.time_slots.length)
            continue;
          const times = section.time_slots
            .map(({ day, start, end }) => `${t(days[day])} ${start}–${end}`)
            .join(" · ");
          if (!options.has(times)) options.set(times, new Set());
          options.get(times).add(section.section_code);
        }
        const firstTimes = options.keys().next().value;
        return (
          <li key={course.subject_code}>
            <Link to={`/courses/${encodeURIComponent(course.subject_code)}`}>
              <strong>{courseText(course, "name")}</strong>{" "}
              <span>({course.subject_code})</span>
            </Link>
            <span className="chat-answer-course-time">
              {showTimes && options.size
                ? Array.from(options, ([times, codes]) => (
                    <span className="chat-section-time" key={times}>
                      <span>
                        {t("Section ")}
                        {[...codes].join(", ")}
                      </span>
                      <strong>{times}</strong>
                    </span>
                  ))
                : options.size > 1
                  ? [
                      firstTimes,
                      t("Multiple schedules · see course details"),
                    ].join(" · ")
                  : firstTimes || t("No complete schedule in the snapshot")}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ChatCourse({ result, timetable, busy, onAdded }) {
  const { t, courseText } = useLanguage();
  const { course, classification, sections } = result;
  const added = timetable.items.some(
    (item) => item.course.subject_code === course.subject_code,
  );
  return (
    <article className="chat-course">
      <div className="chat-course-title">
        <span>
          {course.subject_code} · {course.credits ?? "?"}
          {t(" หน่วยกิต")}
        </span>
        <span
          className={classification.status === "mock" ? "chat-mock" : "badge"}
        >
          {classification.status === "verified"
            ? t("GE ยืนยันจาก export")
            : classification.status === "mock"
              ? t("GE จำลอง")
              : t("ยังไม่ยืนยันว่าเป็น GE")}
        </span>
      </div>
      <h3>
        <Link to={`/courses/${encodeURIComponent(course.subject_code)}`}>
          {courseText(course, "name")}
        </Link>
      </h3>
      <p lang="en">
        {course.subject_name_en !== courseText(course, "name")
          ? course.subject_name_en
          : null}
      </p>
      <p className="hint">
        {t("กลุ่มสาระ 64: ")}
        {classification.groups.map((group) => t(group)).join(", ") ||
          t("ไม่ทราบ")}
        {t(" · สมรรถนะ 67: ")}
        {classification.competencies
          .map((id) => {
            const label = t(competencies[id - 1]);
            const weight = classification.competency_weights?.[id];
            return weight ? `${label} (${weight}%)` : label;
          })
          .join(", ") || t("ไม่ทราบ")}
      </p>
      <p className="hint">
        {t(
          sections.length
            ? "มีหมู่เรียนใน snapshot · ไม่ยืนยันการเปิดสอนปัจจุบัน"
            : "พบรายวิชาใน catalog · ไม่พบหมู่ที่ตรงเงื่อนไขใน snapshot",
        )}
      </p>
      <p className="chat-description">
        {courseText(course, "description") || t("No description available.")}
      </p>
      <details>
        <summary>
          {t("ดูหมู่และเวลาเรียน · ")}
          {sections.length}
          {t(" หมู่ตรงเงื่อนไข")}
        </summary>
        {!sections.length && (
          <p>
            {t(
              "ไม่พบหมู่เรียนใน snapshot ที่ตรงเงื่อนไข ยังสรุปว่าไม่เปิดสอนจริงไม่ได้",
            )}
          </p>
        )}
        {sections.map(
          ({
            section,
            offering,
            snapshot_remaining,
            eligibility,
            conflicts,
            can_plan,
          }) => (
            <div className="chat-section" key={section.section_id}>
              <strong>
                {t("หมู่ ")}
                {section.section_code}
              </strong>
              <div>
                {section.time_slots.map((slot, i) => (
                  <span className="slot" key={i}>
                    {t(days[slot.day])} {slot.start}–{slot.end} ·{" "}
                    {slot.location || t("ไม่ระบุห้อง")}
                  </span>
                ))}
              </div>
              {!section.schedule_complete && (
                <p className="warning">
                  {t("เวลาเรียนไม่ครบ · ")}
                  {t(section.schedule_note)}
                </p>
              )}
              <p>
                {t("ที่นั่งจาก snapshot: ")}
                {snapshot_remaining ?? t("ไม่ทราบ")}
                {t(" · ลงแล้ว")} {section.total_registered ?? "?"}/
                {section.total_seat ?? "?"} {t("(ไม่ใช่จำนวนปัจจุบัน)")}
              </p>
              <p>
                <span
                  className={
                    offering?.status === "mock" ? "chat-mock" : "badge"
                  }
                >
                  {offering?.status === "mock"
                    ? t("สถานะจำลอง")
                    : t("สถานะจาก export / ยังขาดข้อมูล")}
                </span>{" "}
                {offering?.offered === true
                  ? t("เปิดสอน")
                  : offering?.offered === false
                    ? t("ไม่เปิดสอน")
                    : t("ยังยืนยันการเปิดสอนไม่ได้")}{" "}
                {t("· เหลือ ")}
                {offering?.remaining ?? t("ไม่ทราบ")}
                {t(" ที่นั่ง")}
              </p>
              <p>
                {t("ประเภทภาค:")}{" "}
                {offering?.programs
                  .map((p) => (p === "regular" ? t("Regular") : t("Special")))
                  .join(", ") || t("ไม่ทราบ")}{" "}
                ·{" "}
                {eligibility === "program_mismatch"
                  ? t("ประเภทภาคไม่ตรงเงื่อนไข")
                  : eligibility === "program_matches"
                    ? t("ประเภทภาคตรง แต่ยังยืนยันสิทธิ์รายบุคคลไม่ได้")
                    : t("ยังยืนยันสิทธิ์ไม่ได้")}
              </p>
              <p className="hint">
                {t(offering?.eligibility_note) ||
                  t("ยังไม่มีข้อมูลเงื่อนไขลงทะเบียน")}
              </p>
              {conflicts && (
                <p className="warning">{t("เวลาชนกับตารางปัจจุบัน")}</p>
              )}
              <button
                disabled={
                  busy ||
                  timetable.busy ||
                  !timetable.ready ||
                  added ||
                  !can_plan
                }
                onClick={async () => {
                  if (await timetable.add(course, section))
                    onAdded(course, section);
                }}
              >
                {added ? t("อยู่ในตารางแล้ว") : t("เพิ่มหมู่นี้ลงตาราง")}
              </button>
            </div>
          ),
        )}
      </details>
    </article>
  );
}
