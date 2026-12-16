import { planSelection, selectionAnswer } from "./planSelection";
import {
  assessCourse,
  confirmCourseChoice,
  curriculumProgressAnswer,
  degreeProgressIntent,
  planAvailability,
  prerequisiteNotice,
  resolvePlanCourse,
} from "./degreePlan";
import {
  scenarioAnswer,
  scenarioIntent,
  scenarioCoursePrompt,
  scenarioNameReply,
  simulateSetbacks,
} from "./degreeScenarios";
import { overlap } from "./timetable";
import { planAnswer } from "./planAnswer";

const base = (code) => code.split("-")[0];
const personal =
  /แผน(?:การ)?เรียน|แผนหลักสูตร|ติดเอฟ|(?:ได้|ติด)\s*[fF]\b|สอบตก|เกรดเฉลี่ย|\b(?:gpa|gpax)\b|เช็กแผน|เช็คแผน|เกรด(?!ง่าย|ดีง่าย|สวย|ดีๆ)|ผลการเรียน|ผ่าน(?:แล้ว|หรือยัง|ไหม|มั้ย)|เรียนไปแล้ว|ลงซ้ำ|ลงได้ไหม|ลงได้มั้ย|วิชาบังคับก่อน|จบช้า|เรียนเพิ่มปี|ดรอป|ถอน|\b(?:my grades?|my plan|degree plan|transcript|withdraw|prerequisites?)\b/i;
const nextCourses =
  /(?:แนะนำ|เลือก)(?:ราย)?วิชา.*(?:ผลการเรียน|เกรด|ยังขาด|ยังไม่ผ่าน)|(?:ควร|ต้อง)ลง(?:ราย)?วิชาอะไร|^(?:แล้ว|ผม|เรา|หนู|ฉัน)?(?:แนะนำ|ควร|ต้อง)(?:ให้)?(?:ลง|เรียน)(?:วิชา)?อะไร|(?:เทอมหน้า|เทอมนี้).*(?:ลง|เรียน).*ดี|แนะนำวิชา(?:ตามแผน|ที่ยัง|จากเกรด|จากแผน|ให้ฉัน)|^ลงอะไรดี|ตัวไหนแทน|ลงแทน|what (?:courses? )?(?:should|can) i take/i;
const repeatScenario =
  /^(?:แล้ว|ถ้าเป็น|เปลี่ยนเป็น).{1,70}(?:ล่ะ|ละ|แทนล่ะ|บ้างล่ะ)[?？]?$/;
const explicitDemo = /เดโม|ตัวอย่างแผน|แผนตัวอย่าง|sample plan|demo/i;
export const sampleRequested = (text) => explicitDemo.test(text);
export function academicIntent(text, previous) {
  const intent = scenarioIntent(text);
  return !!(
    (previous?.list && planSelection(text, previous)) ||
    intent.grade ||
    intent.delay ||
    degreeProgressIntent(text) ||
    personal.test(text) ||
    nextCourses.test(text) ||
    (previous &&
      (intent.impact ||
        (previous.grade && repeatScenario.test(text)) ||
        /แล้วถ้า|ตัวนี้|วิชานี้|ต้องลงอะไร|แล้วต้อง|ตัวแรก/.test(text) ||
        (previous.choices && scenarioNameReply(text))))
  );
}

export function omittedSubjects(report) {
  const skip = new Set(report.completed_bases || []);
  for (const row of report.enrolled) skip.add(base(row.subject_code));
  for (const row of report.courses) {
    if (
      ["passed", "in_progress"].includes(row.state) ||
      row.requirements.some((rule) => rule.status !== "satisfied")
    )
      skip.add(base(row.code));
  }
  return [...skip].filter((code) => /^\d{8}$/.test(code));
}

export function alternativesFor(report, planned, avoid = []) {
  const excluded = new Set([
    ...omittedSubjects(report),
    ...avoid.map(base),
    ...planned.map((x) => base(x.course.subject_code)),
  ]);
  const available = planAvailability(report, planned);
  const gaps = new Map();
  function visit(groups) {
    for (const g of groups) {
      if (
        g.remaining > 0 &&
        !(g.children || []).some((child) => child.remaining > 0)
      )
        gaps.set(g.id, g.name);
      visit(g.children || []);
    }
  }
  visit(report.groups);
  const partial = report.prerequisites_unavailable;
  const gapFor = (c) =>
    [...gaps.keys()].find(
      (id) => c.group === id || c.group.startsWith(id + "."),
    );
  const candidates = report.courses.filter(
    (c) =>
      !excluded.has(base(c.code)) &&
      c.group &&
      gapFor(c) &&
      (!partial ||
        ((!c.grade || ["failed", "withdrawn"].includes(c.state)) &&
          !report.review_codes?.includes(c.code))),
  );
  const seen = new Set();
  return candidates
    .map((course) => {
      if (!partial)
        return { course, fit: assessCourse(course, report, available) };
      // Schedule comparison alone never establishes eligibility.
      const sections = course.sections || [];
      const free = sections.some((section) =>
        section.time_slots.every(
          (slot) => !available.slots.some((other) => overlap(slot, other)),
        ),
      );
      const status = sections.length && !free ? "conflict" : "unverified";
      return {
        course,
        fit: {
          status,
          group: gaps.get(gapFor(course)),
          free: free && available.complete,
        },
      };
    })
    .filter(({ fit }) =>
      ["fits", "unknown_schedule", "unverified"].includes(fit.status),
    )
    .sort(
      (a, b) =>
        Number(b.fit.status === "fits") - Number(a.fit.status === "fits") ||
        Number(b.course.state === "failed") -
          Number(a.course.state === "failed") ||
        Number(!!b.fit.free) - Number(!!a.fit.free) ||
        (a.course.plan_periods?.[0]?.class_year ?? 99) -
          (b.course.plan_periods?.[0]?.class_year ?? 99),
    )
    .filter(({ course }) => {
      if (seen.has(base(course.code))) return false;
      seen.add(base(course.code));
      return true;
    })
    .slice(0, 3);
}

function suggest(
  report,
  planned,
  avoid,
  l,
  rows = alternativesFor(report, planned, avoid),
) {
  if (report.prerequisites_unavailable) {
    if (!rows.length)
      return l(
        "ยังหาเพิ่มจากหมวดที่ขาดไม่ได้ครับ ลองดูหน่วยกิตที่เหลือในแผน แล้วเช็กเงื่อนไขรายวิชากับหลักสูตรอีกครั้ง",
        "No further candidates in the remaining groups. Check the credit breakdown and course conditions with your program.",
      );
    return [
      l(
        "จากผลการเรียนของคุณ ผมคัดวิชาในหมวดที่ยังขาดให้ครับ ตัดวิชาที่ผ่านแล้วและที่ลงอยู่เทอมนี้ออกแล้ว",
        "Based on your results, these courses are in remaining groups. I excluded passed and enrolled courses.",
      ),
      ...rows.map(({ course, fit }, i) => {
        const reason =
          course.state === "failed"
            ? l("น่ากลับมาเก็บก่อน", "consider a retake")
            : course.state === "withdrawn"
              ? l("เคยถอน ยังไม่พบผลผ่าน", "previously withdrawn")
              : fit.group;
        return (
          i +
          1 +
          ". " +
          course.name +
          " (" +
          course.code +
          ")" +
          (reason ? " · " + reason : "") +
          (fit.free ? l(" · มีหมู่ที่ไม่ชนตาราง", " · a section fits") : "")
        );
      }),
      l(
        "ยังตรวจวิชาบังคับก่อนและวิชาเรียนควบไม่ได้ครับ ก่อนลงจริงให้เช็กเงื่อนไขและหมู่เรียนใน MyKU อีกครั้ง",
        "I couldn’t verify prerequisites or corequisites. Check eligibility and sections in MyKU before registering.",
      ),
    ].join("\n");
  }
  if (!rows.length)
    return l(
      "ยังไม่เจอวิชาในหมวดที่ขาดที่ตรวจเงื่อนไขได้ครบครับ ลองเช็กเวลาเรียนและวิชาบังคับก่อนกับอาจารย์ที่ปรึกษา",
      "I couldn’t verify a suitable course in your remaining groups. Check schedules and prerequisites with an adviser.",
    );
  return [
    l(
      "ลองดูวิชาในหมวดที่ยังขาดเหล่านี้ครับ",
      "Consider these courses in your remaining groups.",
    ),
    ...rows.map(
      ({ course, fit }, i) =>
        i +
        1 +
        ". " +
        course.name +
        " (" +
        course.code +
        ") · " +
        (fit.status === "fits"
          ? l("เวลาไม่ชนกับตารางที่มี", "fits the known timetable")
          : l("ยังต้องตรวจเวลาและหน่วยกิต", "check times and credits")),
    ),
    l(
      "ตรวจหมู่เรียนและสิทธิ์จริงใน MyKU อีกครั้งนะครับ",
      "Check sections and eligibility in MyKU.",
    ),
  ].join("\n");
}

export function timingRisk(report, course, affected, l) {
  const years = report.courses.flatMap((c) =>
    (c.plan_periods || []).map((p) => p.class_year),
  );
  if (
    !report.class_year ||
    !years.length ||
    report.requirements_incomplete ||
    report.review_codes?.some((code) =>
      [course, ...affected.map((x) => x.course)].some(
        (c) => base(c.code) === base(code),
      ),
    ) ||
    affected.some((x) => x.reasons.some((r) => r.kind === "review"))
  )
    return l(
      "ยังประเมินปีจบไม่ได้ครับ ต้องตรวจปีที่เข้าเรียน แผนรายเทอม และเงื่อนไขที่ยังไม่ชัดเจนกับหลักสูตร",
      "Check entry year, plan terms and unresolved requirements before estimating graduation.",
    );
  // Lower bound in regular terms only, assuming every required course is offered.
  const nodes = [course, ...affected.map((x) => x.course)];
  const distance = new Map([[course.code, 0]]);
  for (let n = 0; n < nodes.length; n++) {
    let changed = false;
    for (const c of nodes)
      for (const r of c.requirements) {
        if (
          !distance.has(r.code) ||
          r.status === "satisfied" ||
          r.status === "review"
        )
          continue;
        const depth = distance.get(r.code) + (r.type === "pre" ? 1 : 0);
        if (depth > (distance.get(c.code) ?? -1)) {
          distance.set(c.code, depth);
          changed = true;
        }
      }
    if (!changed) break;
    if (n === nodes.length - 1)
      return l(
        "เงื่อนไขวิชาวนกัน ต้องให้หลักสูตรตรวจแผนก่อนประเมินปีจบครับ",
        "Cyclic requirements need a curriculum review.",
      );
  }
  const lastYear = Math.max(...years);
  const earliest =
    (report.class_year - 1) * 2 + Math.min(report.period.semester, 2);
  const final = earliest + Math.max(...distance.values());
  const year = Math.floor(final / 2) + 1,
    term = (final % 2) + 1;
  return l(
    (year > lastYear
      ? "มีโอกาสจบช้าครับ แต่ยังบอกไม่ได้ว่าต้องเพิ่มเต็มปีหรือเปล่า"
      : "ยังมีโอกาสจบตามแผนครับ") +
      " ถ้าต้องเก็บชุดนี้ทั้งหมด เริ่มลงซ้ำเทอมปกติถัดไป และวิชาเปิดให้เรียนต่อกันได้ทุกเทอมโดยผ่านครั้งเดียว ไม่นับซัมเมอร์ จะเรียนตัวสุดท้ายได้เร็วสุดประมาณปี " +
      year +
      " เทอม " +
      term +
      " " +
      (year > lastYear
        ? "ซึ่งเลยปีสุดท้ายในแผนครับ"
        : "ยังอยู่ในกรอบปีของแผน แต่ต้องตรวจภาคที่เปิดจริงและหน่วยกิตที่เหลือก่อนสรุปครับ"),
    "Assuming all these courses are required and offered, a retake next regular term, no summers and no failures, the sequence could finish in year " +
      year +
      ", term " +
      term +
      ". " +
      (year > lastYear
        ? "This exceeds the plan horizon."
        : "This fits within the planned years.") +
      " Actual offerings and remaining credits may change the estimate.",
  );
}

export function advise(
  text,
  report,
  planned,
  previous,
  l,
  maxCredits = Infinity,
) {
  const period =
    l("อิงผลก่อนเทอม ", "Grades before term ") +
    report.period.semester +
    "/" +
    report.period.academic_year;
  const request = planSelection(text, previous);
  if (request) {
    const suggestions =
      request.kind === "unfinished"
        ? alternativesFor(report, planned, previous?.avoid || [])
        : [];
    const answer = selectionAnswer(
      { ...request, question: text },
      report,
      planned,
      previous,
      l,
      suggestions,
      maxCredits,
    );
    return { ...answer, text: answer.text + "\n\n" + period };
  }
  const intent = scenarioIntent(text);
  const grade =
    intent.grade ||
    (/ติดเอฟ|(?:ได้|ติด)\s*f\b|สอบตก/i.test(text) ? "F" : null) ||
    (/ถอน|ดรอป|withdraw/i.test(text) ? "W" : null);
  if (/เกรดเฉลี่ย|\b(?:gpa|gpax)\b/i.test(text))
    return {
      text: l(
        "รายงานนี้มีผลแยกตามวิชาที่นับในแผน ยังยืนยันเกรดเฉลี่ยรวมไม่ได้ครับ ตรวจ GPAX จากใบผลการเรียนใน MyKU ได้เลย",
        "This report only covers plan courses. Check MyKU for your official GPA.",
      ),
    };
  const continuing = !grade && previous?.choices && scenarioNameReply(text);
  const chosen = continuing && confirmCourseChoice(text, previous.choices);
  const resolved = resolvePlanCourse(text, report.courses, previous?.code);
  const source =
    chosen ||
    resolved.course ||
    (!grade && (intent.delay || intent.impact) && !resolved.candidates.length
      ? report.courses.find((c) => c.code === previous?.code)
      : null);
  const outcome =
    grade ||
    (continuing ||
    intent.delay ||
    intent.impact ||
    (repeatScenario.test(text) && resolved.candidates.length)
      ? previous?.grade
      : null);
  const result = (answer, scenario) => ({
    text: answer + "\n\n" + period,
    scenario,
  });
  if (outcome) {
    if (!source) {
      const choices = resolved.candidates.length
        ? resolved.candidates.slice(0, 6)
        : previous?.choices || [];
      return result(scenarioCoursePrompt(choices, l), {
        choices,
        grade: outcome,
        delay: intent.delay || previous?.delay,
      });
    }
    const title = source.name + " (" + source.code + ")";
    if (source.state === "passed" && grade === "F")
      return result(
        l(
          title +
            " มีผลผ่านแล้วในแผนของคุณครับ ถ้ากำลังสมมติว่าไม่ผ่าน ยังบอกจำนวนปีที่ต้องเรียนเพิ่มไม่ได้ ต้องดูรอบเปิดสอนและวิชาที่ต้องผ่านตัวนี้ก่อน",
          title +
            " is already passed in your record. A hypothetical failure alone cannot establish a graduation delay.",
        ),
        { code: source.code, grade: outcome },
      );
    if (source.state === "passed")
      return result(
        l(
          title + " ผ่านแล้วครับ ผมจึงไม่นับว่าต้องลงซ้ำ",
          title + " is already passed. I haven’t counted a retake.",
        ),
      );
    if (report.completed_bases?.includes(base(source.code)))
      return result(
        l(
          "พบผลผ่านในรหัสวิชาเดียวกันคนละรุ่น ต้องตรวจการเทียบวิชากับหลักสูตรก่อนประเมินครับ",
          "A different revision of this course was passed. Check equivalence with your program first.",
        ),
      );
    if (report.prerequisites_unavailable) {
      const avoid = [source.code];
      return result(
        [
          outcome === "F"
            ? l(
                "ถ้าได้ F ในวิชา " +
                  title +
                  " ยังสรุปไม่ได้ว่าต้องเรียนเพิ่มอีกปีครับ ถ้าเป็นวิชาบังคับ ให้เช็กรอบเปิดสอนครั้งถัดไปก่อน",
                "If you fail " +
                  title +
                  ", check the next offering if it’s required. A full year of delay isn’t certain.",
              )
            : title,
          prerequisiteNotice(l),
          l(
            "ถ้าอยากวางแผนต่อ ลองถามว่า “แล้วควรลงอะไรแทน” ได้เลยครับ",
            "Ask what else you could take to explore other options.",
          ),
        ].join("\n\n"),
        { code: source.code, grade: outcome, avoid },
      );
    }
    const assumptions = { [source.code]: outcome };
    const affected = simulateSetbacks(report.courses, assumptions);
    const avoid = [source.code, ...affected.map((x) => x.course.code)];
    const lines = [
      source.state === "in_progress"
        ? l(
            "ลองจำลองผลของ " + title + " โดยยังไม่ได้เปลี่ยนทะเบียนจริงครับ",
            "Simulation for " + title + ". No enrollment has changed.",
          )
        : l(
            "ไม่พบ " +
              title +
              " ในรายการที่ลงอยู่เทอมนี้ จึงประเมินเป็นกรณีสมมติเท่านั้นครับ",
            title +
              " isn’t marked as enrolled for this term. This is hypothetical.",
          ),
      timingRisk(report, source, affected, l),
      source.credits != null &&
        l(
          "ถ้ายังต้องใช้วิชานี้ จะต้องเก็บอีก " +
            source.credits +
            " หน่วยกิตจากวิชานี้ โดยไม่หักหน่วยกิตเดิมที่ผ่านแล้ว",
          "If required, " +
            source.credits +
            " credits from this course remain to be earned.",
        ),
      scenarioAnswer(assumptions, affected, l),
      suggest(report, planned, avoid, l),
    ];
    return result(lines.filter(Boolean).join("\n\n"), {
      code: source.code,
      grade: outcome,
      avoid,
    });
  }
  if (nextCourses.test(text) && !degreeProgressIntent(text)) {
    const avoid = previous?.avoid || [];
    const rows = alternativesFor(report, planned, avoid);
    return result(suggest(report, planned, avoid, l, rows), {
      avoid,
      list: rows.map((row) => row.course),
      selected: rows.map((_, i) => i),
    });
  }
  if (!source && resolved.candidates.length > 1)
    return result(scenarioCoursePrompt(resolved.candidates, l), {
      choices: resolved.candidates,
      question: text,
    });
  if (
    !source &&
    /เกรด|ผลการเรียน/i.test(text) &&
    !/^(?:ขอ|ดู|ขอดู|เช็ค|เช็ก|แสดง)?(?:เกรด|ผลการเรียน)(?:ของฉัน|ของผม|ทั้งหมด|หน่อย|ครับ|ค่ะ|เทอมนี้|ของเรา|\s)*$/.test(
      text,
    )
  )
    return result(
      l(
        "ยังจับคู่ชื่อวิชาไม่ได้ครับ พิมพ์ว่า ดูเกรด ตามด้วยรหัสวิชาได้เลย",
        "Please ask for the grade using the course code.",
      ),
    );
  if (!source && /เกรด|ผลการเรียน|my grades|transcript/i.test(text)) {
    const rows = report.courses
      .filter((c) => c.grade)
      .map((c) => c.name + " (" + c.code + ") · " + c.grade);
    return result(
      [
        l("ผลที่นำมานับในแผนนี้", "Results used for this plan"),
        ...rows.slice(0, 15),
        rows.length > 15 &&
          l("ดูที่เหลือในหน้าแผนการเรียน", "See the degree plan for more."),
        !rows.length && l("ยังไม่มีผลในแผน", "No results in this plan."),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  if (!source && /แผน(?:การ)?เรียน|my plan|degree plan/i.test(text)) {
    const rows = alternativesFor(report, planned);
    return result(
      curriculumProgressAnswer(text, report, l) +
        "\n" +
        suggest(report, planned, [], l, rows),
      { list: rows.map((row) => row.course), selected: rows.map((_, i) => i) },
    );
  }
  if (
    source &&
    /เกรด|ผลการเรียน|ผ่านหรือยัง|ผ่านไหม|ผ่านมั้ย|my grades?/i.test(text)
  ) {
    const when = source.grade_period;
    const label = source.name + " (" + source.code + ")";
    return result(
      source.grade
        ? label +
            " · " +
            source.grade +
            (when ? " · " + when.semester + "/" + when.academic_year : "")
        : l(
            "ยังไม่มีผลของ " + label + " ก่อนเทอมที่เลือกครับ",
            "No earlier result for " + label,
          ),
      { code: source.code },
    );
  }
  const question =
    chosen && previous?.question
      ? previous.question.replace(/\d{8}(?:-\d{2})?/g, "") + " " + chosen.code
      : text;
  const [answer, code] = planAnswer(
    question,
    report,
    planAvailability(report, planned),
    source?.code || previous?.code,
    l,
  );
  return result(answer, code ? { code } : undefined);
}
