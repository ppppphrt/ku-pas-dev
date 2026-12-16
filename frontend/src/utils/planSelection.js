import { arrangeRequired } from "./arrangeRequired";
import {
  assessCourse,
  planAvailability,
  resolvePlanCourse,
} from "./degreePlan";
import { assessments, meetingsText } from "./planAnswer";
import { overlap } from "./timetable";

const base = (code) => code.split("-")[0];
const digits = (text) => text.replace(/[๐-๙]/g, (d) => "๐๑๒๓๔๕๖๗๘๙".indexOf(d));
const counts = ["หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด"];
const pastWithdrawal =
  /(?:เคย|ที่)(?:ถอน|ดรอป)|(?:ถอน|ดรอป)(?:ไป|แล้ว|มา|ไว้)|ติด\s*w\b|withdrawn|withdrew/i;
const unfinished =
  /ยัง(?:ไม่ได้|ไม่)ผ่าน|ไม่เคยผ่าน|ยังขาด|ยังไม่ได้เรียน|ยังไม่ได้เก็บ|not (?:yet )?passed|unpassed/i;
const addRequest =
  /^(?:แล้ว)?(?:ช่วย|ขอ|อยาก|ลอง)?(?:เพิ่ม|จัด(?:ลง)?ตาราง|เอา.+(?:เข้าตาราง|ลงตาราง)|add\b|schedule\b)/i;
const codePattern = /(?<!\d)\d{8}(?:-\d{2})?(?!\d)/g;

// Resolve private list replies before the general "add course" and search routes.
export function planSelection(text, previous) {
  const q = digits(text.trim())
    .replace(/(?:ให้หน่อย|หน่อย|นะครับ|ครับ|ค่ะ|คะ|[?？])+$/, "")
    .trim();
  if (
    /ถ้า(?:ผม|หนู|เรา|ฉัน)?\s*(?:ถอน|ดรอป)|สมมติ|กระทบ|จบช้า|what if|impact/i.test(
      q,
    )
  )
    return null;
  const add = addRequest.test(q);
  const codes = [...new Set(q.match(codePattern) || [])];
  if (/^(?:ช่วย|ขอ)?(?:ลบ|เอาออก|remove)|หมู่|section/i.test(q)) return null;
  if (codes.length > 1) return { kind: "codes", codes, add };
  if (codes.length && (pastWithdrawal.test(q) || unfinished.test(q)))
    return { kind: "codes", codes, add };
  const list = previous?.list;
  if (list?.length) {
    const reply = q
      .replace(/^(?:แล้ว|ขอ|ช่วย)\s*/, "")
      .replace(
        /(?:ลง(?:พร้อมกัน)?(?:ใน)?(?:เทอมนี้)?ได้(?:ไหม|มั้ย)|ล่ะ|ละ|ด้วย)$/,
        "",
      )
      .replace(
        /^(?:ช่วย|ขอ)?(?:เพิ่ม(?:ราย)?วิชา|เพิ่ม|จัดตาราง|เลือก|เอา|ดู|เช็ก|เช็ค|add)\s*/i,
        "",
      )
      .replace(/(?:เข้า|ใน|ลง)ตาราง(?:เรียน)?$/, "")
      .trim();
    const all = reply.match(
      /^(?:ทั้งหมด|ทุก|ทั้ง|ครบ|all)\s*(\d{1,2}|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด)?\s*(?:รายวิชา|วิชา|ตัว|ข้อ|courses?)?(?:เลย)?$/i,
    );
    if (all) {
      const n = Number(all[1]) || counts.indexOf(all[1]) + 1;
      return {
        kind: "selection",
        add,
        indices: n && n !== list.length ? [] : list.map((_, i) => i),
      };
    }
    const numbers = reply
      .replace(/(?:ข้อ|ลำดับ|ตัว|วิชา)(?:ที่)?|option/gi, "")
      .trim();
    if (
      /^\d{1,2}(?:[\s,、+&]+\d{1,2}|\s*(?:และ|กับ|and)\s*\d{1,2})*[.)]?$/i.test(
        numbers,
      )
    ) {
      return {
        kind: "selection",
        add,
        indices: [...new Set(numbers.match(/\d+/g).map((n) => Number(n) - 1))],
      };
    }
    if (
      /^(?:เพิ่ม(?:ใน|เข้า|ลง)ตาราง(?:เรียน)?|จัดตารางให้เลย|เพิ่มเลย|add to timetable)$/i.test(
        q,
      )
    )
      return { kind: "selection", add: true, indices: previous.selected };
  }
  if (pastWithdrawal.test(q) || (/ถอน|ดรอป/.test(q) && unfinished.test(q)))
    return { kind: "withdrawn", add };
  if (unfinished.test(q) && (add || /ลง|เทอม|ทะเบียน|retake|enroll/i.test(q)))
    return { kind: "unfinished", add };
  if (
    list?.length &&
    codes.length &&
    !/เกรด|ถอน|ดรอป|สอบตก|ได้\s*f|เรียนก่อน|หมู่|section/i.test(q)
  )
    return { kind: "codes", codes, add };
  return null;
}

function check(course, report, available, existing, completed, review) {
  const id = base(course.code);
  if (completed.has(id) || course.state === "passed")
    return { status: "passed" };
  if (existing.has(id) || course.state === "in_progress")
    return { status: "existing" };
  if (review.has(id)) return { status: "review" };
  const fit = assessCourse(course, report, available);
  if (
    fit.status !== "review" ||
    !available.complete ||
    !report.prerequisites_unavailable
  )
    return fit;
  if (!course.sections.length || course.credits == null)
    return { status: "unknown_schedule" };
  const section = course.sections.find((s) =>
    s.time_slots.every(
      (slot) => !available.slots.some((b) => overlap(slot, b)),
    ),
  );
  return section ? { status: "unverified", section } : { status: "conflict" };
}

export function selectionAnswer(
  request,
  report,
  planned,
  previous,
  l,
  suggestions,
  maxCredits,
) {
  const available = planAvailability(report, planned);
  const existing = new Set(available.existing.map(base));
  const completed = new Set(report.completed_bases || []);
  const review = new Set((report.review_codes || []).map(base));
  const evaluate = (c) =>
    check(c, report, available, existing, completed, review);
  let list, selected;
  const invalid = () => ({
    text: l(
      "เลขที่เลือกไม่ตรงกับรายการครับ ลองพิมพ์เลขตามรายการ เช่น “1, 2” หรือ “ทั้งหมด”",
      "Choose numbers from the list, e.g. “1, 2”, or type “all”.",
    ),
    scenario: previous,
  });
  if (request.kind === "selection") {
    list = previous.list;
    selected = request.indices;
    if (!selected?.length || selected.some((i) => !list[i])) return invalid();
  } else if (request.kind === "codes") {
    list = request.codes.map(
      (code) => resolvePlanCourse(code, report.courses).course,
    );
    const unknown = request.codes.filter((_, i) => !list[i]);
    if (unknown.length)
      return {
        text:
          l(
            "ยังจับคู่รหัสเหล่านี้กับแผนไม่ได้ครับ ขอรหัสเต็มพร้อมรุ่นวิชา ",
            "Please check these codes and include their revisions: ",
          ) + unknown.join(", "),
        scenario: previous,
      };
  } else if (request.kind === "withdrawn") {
    list = report.courses.filter(
      (c) => c.state === "withdrawn" && !completed.has(base(c.code)),
    );
    const named = resolvePlanCourse(
      request.question,
      report.courses,
    ).candidates;
    if (named.length) list = named;
  } else {
    const named = resolvePlanCourse(
      request.question,
      report.courses,
    ).candidates;
    list = named.length ? named : suggestions.map(({ course }) => course);
    if (
      !named.length &&
      request.add &&
      list.some((c) => evaluate(c).status === "fits")
    )
      list = list.filter((c) => evaluate(c).status === "fits");
  }
  if (!list.length)
    return {
      text:
        request.kind === "withdrawn"
          ? l(
              "ไม่พบวิชาที่เคยถอนและยังไม่มีผลผ่านก่อนเทอมนี้ครับ ถ้าต้องการเช็กวิชาเฉพาะ ส่งรหัสวิชามาได้เลย",
              "I found no earlier withdrawals still missing a pass. You can check a specific course by code.",
            )
          : l(
              "ยังไม่พบวิชาในหมวดที่ขาดที่จัดลงตารางได้ครับ ลองตรวจวิชาบังคับก่อนและรอบเปิดสอนกับภาควิชา",
              "No suitable courses were found in incomplete groups. Check prerequisites and offerings with your department.",
            ),
    };
  selected ??= list.map((_, i) => i);
  const scenario = {
    list,
    selected,
    meetings: { ...previous?.meetings },
    sectionIds: { ...previous?.sectionIds },
    code: selected.length === 1 ? list[selected[0]].code : undefined,
  };
  const rows = selected.map((i) => ({ i, c: list[i], fit: evaluate(list[i]) }));
  const lines = [];
  if (
    request.kind === "withdrawn" &&
    rows.every(({ c }) => c.state === "withdrawn")
  )
    lines.push(
      l(
        "เคยถอนแล้วก็ยังวางแผนเรียนซ้ำได้ครับ ผมเจอ " +
          rows.length +
          " วิชาที่ยังไม่พบผลผ่าน",
        "I found " +
          rows.length +
          " previously withdrawn courses without a pass. These are potential retakes.",
      ),
    );
  else if (request.kind === "unfinished")
    lines.push(
      l(
        "ผมคัดจากหมวดที่ยังขาด โดยตัดวิชาที่ผ่านแล้วและที่ลงอยู่เทอมนี้ออกครับ",
        "I shortlisted courses in incomplete groups, excluding passed and enrolled courses.",
      ),
    );
  // A time match is useful even when KU cannot verify prerequisites.
  // Only a checked set can become a pending timetable change.
  const ready = rows.filter(({ fit }) => fit.status === "fits");
  const candidates = ready.length
    ? ready
    : rows.filter(({ fit }) => fit.status === "unverified");
  const credits = candidates.reduce((n, { c }) => n + c.credits, 0);
  const load = new Map(
    planned.map(({ course }) => [base(course.subject_code), course.credits]),
  );
  for (const c of report.courses)
    if (c.state === "in_progress" && !load.has(base(c.code)))
      load.set(base(c.code), c.credits);
  const over =
    credits + [...load.values()].reduce((sum, n) => sum + (n || 0), 0) >
    maxCredits;
  const unique =
    new Set(candidates.map(({ c }) => base(c.code))).size === candidates.length;
  const preview =
    candidates.length && unique && candidates.length <= 8
      ? arrangeRequired(
          candidates.map(({ c }) => ({
            course: {
              subject_code: c.catalog_code || c.code,
              subject_name_th: c.name,
              subject_name_en: c.name_en || c.name,
              credits: c.credits,
              sections: c.sections,
            },
          })),
          available.items,
        )
      : null;
  const plan = request.add && ready.length && !over ? preview : null;
  if (rows.length > 1 && request.kind !== "unfinished") {
    if (preview && candidates.length === rows.length)
      lines.push(
        l(
          "ถ้าดูเฉพาะเวลา ทั้ง " +
            rows.length +
            " วิชาจัดพร้อมกันได้ครับ รวม " +
            credits +
            " หน่วยกิต",
          "All " +
            rows.length +
            " courses fit together by time (" +
            credits +
            " credits).",
        ),
      );
    else if (candidates.length === rows.length)
      lines.push(
        l(
          "แต่ละวิชามีหมู่ที่ว่าง แต่ยังจัดทั้งชุดให้เรียนพร้อมกันไม่ได้ครับ",
          "Each fits separately, but I couldn't fit them together.",
        ),
      );
    else if (candidates.length)
      lines.push(
        l(
          "จาก " +
            rows.length +
            " วิชา มี " +
            candidates.length +
            " วิชาที่เจอหมู่เรียนไม่ชนตารางเดิมครับ",
          candidates.length +
            " of " +
            rows.length +
            " courses have a section that fits your timetable.",
        ),
      );
  }
  const settled = rows.every(({ fit }) =>
    ["passed", "existing"].includes(fit.status),
  );
  if (settled && rows.length > 1)
    lines.push(
      l(
        "วิชาที่เลือกผ่านแล้วหรือมีในตารางอยู่แล้วครับ ไม่ต้องเพิ่มซ้ำ",
        "All selected courses are passed or already on your timetable.",
      ),
    );
  // Summarize a repeated group selection without presenting missing times as a conflict.
  const missing = rows.filter(({ fit }) => fit.status === "unknown_schedule");
  if (missing.length && rows.length > 1) {
    const numbers = missing.map(({ i }) => i + 1).join(", ");
    lines.push(
      l(
        "ยังบอกไม่ได้ว่าเรียนพร้อมกันได้ไหมครับ ข้อ " +
          numbers +
          " ยังมีข้อมูลหมู่เรียนหรือหน่วยกิตไม่ครบ",
        "I can’t check the full combination yet. Options " +
          numbers +
          " lack complete section times or credits.",
      ),
    );
  }
  if (
    request.kind === "selection" &&
    !request.add &&
    rows.length > 1 &&
    missing.length &&
    rows.every(({ fit }) =>
      ["passed", "existing", "unknown_schedule"].includes(fit.status),
    )
  ) {
    for (const [status, summary] of [
      ["passed", l("ผ่านแล้วครับ ไม่ต้องลงซ้ำ", "already passed")],
      ["existing", l("มีในตารางแล้วครับ", "already on your timetable")],
    ]) {
      const numbers = rows
        .filter(({ fit }) => fit.status === status)
        .map(({ i }) => i + 1);
      if (numbers.length)
        lines.push(l("ข้อ ", "Options ") + numbers.join(", ") + " " + summary);
    }
    lines.push(
      l(
        "ลองดูหมู่ที่เปิดใน MyKU แล้วเทียบเวลาเรียนอีกครั้งครับ",
        "Check the sections offered in MyKU and compare their times.",
      ),
    );
    return { text: lines.join("\n"), scenario };
  }
  for (const { i, c, fit } of rows) {
    const chosen = preview?.find(
      (item) => item.course.subject_code === (c.catalog_code || c.code),
    );
    const section =
      chosen?.section || fit.section || fit.options?.[0]?.[0]?.section;
    if (section) {
      scenario.meetings[i] = section.time_slots;
      scenario.sectionIds[i] = section.section_id;
    }
    const reason =
      section && ["fits", "unverified"].includes(fit.status)
        ? l("หมู่ ", "Section ") +
          section.section_code +
          " · " +
          meetingsText(section, l) +
          l(" เวลาไม่ชนตารางเดิม", " fits your current schedule")
        : l(...assessments[fit.status]);
    const needs = [
      ...new Set(
        (fit.related || [])
          .filter((rule) => base(rule.code) !== base(c.code))
          .map((rule) => rule.name || rule.code),
      ),
    ].join(", ");
    const detail =
      fit.status === "unknown_schedule" && rows.length > 1
        ? l("ยังเช็กเวลาไม่ได้", "Schedule unverified")
        : reason;
    const extra = needs
      ? l(" · เช็กเงื่อนไขร่วมกับ ", " · Check related requirements for ") +
        needs
      : "";
    lines.push(
      i +
        1 +
        ". " +
        l(c.name, c.name_en || c.name) +
        " (" +
        c.code +
        ") · " +
        detail +
        extra,
    );
  }
  if (settled) return { text: lines.join("\n"), scenario };
  const incomplete =
    report.prerequisites_unavailable || report.requirements_incomplete;
  if (!available.complete)
    lines.push(
      l(
        "เวลาเรียนในตารางเดิมยังไม่ครบ เลยเช็กเวลาชนไม่ได้ครับ",
        "Some existing times are missing, so conflicts cannot be checked.",
      ),
    );
  lines.push(
    incomplete
      ? l(
          "ยังตรวจวิชาบังคับก่อนและวิชาเรียนควบได้ไม่ครบ จึงยืนยันสิทธิ์ลงซ้ำไม่ได้ครับ ลองเช็กเงื่อนไขและหมู่ที่เปิดใน MyKU อีกครั้ง",
          "I couldn't verify prerequisites or corequisites. Check eligibility and sections in MyKU.",
        )
      : l(
          "ก่อนลงจริง เช็กหมู่ที่เปิด ที่นั่ง และสิทธิ์ใน MyKU อีกครั้งครับ",
          "Check actual offerings, seats and eligibility in MyKU.",
        ),
  );
  if (over)
    lines.push(
      l(
        "ชุดนี้เกินเพดานหน่วยกิตในแอปครับ ลองเลือกเพิ่มทีละวิชา",
        "This exceeds the credit limit. Try adding fewer courses.",
      ),
    );
  else if (plan)
    lines.push(
      l("ผมจัดหมู่ที่ไม่ชนกันได้สำหรับข้อ ", "I can schedule options ") +
        ready.map((r) => r.i + 1).join(", ") +
        l(
          " พิมพ์ “ยืนยัน” เพื่อเพิ่มเฉพาะรายการนี้ในตารางของแอป หรือ “ยกเลิก” ยังไม่มีการลงทะเบียนใน MyKU",
          " only. Type “confirm” to add these to the app timetable, or “cancel”. MyKU is unchanged.",
        ),
    );
  else if (request.add && incomplete && !ready.length)
    lines.push(
      l(
        "ผมยังไม่ได้เพิ่มวิชาในตารางครับ",
        "I haven’t added anything to your timetable.",
      ),
    );
  else if (request.add)
    lines.push(
      !ready.length
        ? l(
            "ยังไม่ได้เพิ่มวิชาลงตาราง เพราะยังไม่มีวิชาที่ผ่านการตรวจครบครับ",
            "Nothing added. No course could be fully checked.",
          )
        : l(
            "ยังจัดทั้งชุดพร้อมกันไม่ได้ครับ ลองพิมพ์ “เพิ่มข้อ " +
              (ready[0].i + 1) +
              "” เพื่อเลือกทีละวิชา",
            "I couldn't schedule these together. Try “add " +
              (ready[0].i + 1) +
              "”.",
          ),
    );
  else if (ready.length)
    lines.push(
      l(
        "พิมพ์ “เพิ่มข้อ " + (ready[0].i + 1) + "” เพื่อดูตารางก่อนยืนยันครับ",
        "Type “add " + (ready[0].i + 1) + "” to preview the timetable.",
      ),
    );
  return {
    text: lines.join("\n"),
    scenario,
    action: plan ? { kind: "confirm", plan } : undefined,
  };
}
