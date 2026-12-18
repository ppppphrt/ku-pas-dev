import { fitsLimits } from "./scheduling";
import { meetingsText } from "./planAnswer";
import { discover } from "../services/courseApi";
import { arrangeRequired, requiredSections } from "./arrangeRequired";
import { catalogQueries, resolvePlanCourse } from "./degreePlan";
import { omittedSubjects } from "./adviser";

const number = /^(?:ตัว(?:ที่)?|ข้อ|option)?\s*(\d{1,2})$/i;
// A semester describes the request, never the course to look up.
const period =
  /^(?:สำหรับ\s*|ใน\s*|ให้\s*)?(?:(?:เทอม|ภาคเรียน|ภาค)\s*(?:นี้|หน้า|ถัดไป|ต้น|ปลาย|ฤดูร้อน|(?:ที่\s*)?[123๑๒๓](?![0-9๐-๙])(?:\s*[/-]\s*(?:25|๒๕)?[0-9๐-๙]{2})?)|ซัมเมอร์|(?:this|next) (?:term|semester)\b)\s*/i;
const planStart =
  /^(?:อยากให้|อยาก|ขอให้|ขอ|รบกวน)?\s*(?:ช่วย\s*)?(?:วางแผนตาราง(?:เรียน)?|จัดตาราง(?:เรียน)?(?:ก่อนลงทะเบียน)?|วางแผนก่อนลงทะเบียน|จัดหมู่เรียน|plan before registration|plan my (?:timetable|schedule))\s*/i;

function scheduleCommand(q, previous) {
  const prefix = q.match(period)?.[0] || "";
  const rest = q.slice(prefix.length);
  const start = rest.match(planStart)?.[0];
  const collecting = previous?.kind === "collect" && previous.action === "plan";
  if (!start && !collecting) return null;
  const content = rest
    .slice(start?.length || 0)
    .replace(/(?:ได้(?:ไหม|มั้ย|มั๊ย)|ให้หน่อย|หน่อย|นะ|\s)+$/u, "")
    .trim();
  const term = (prefix || content.match(period)?.[0] || previous?.term || "")
    .trim()
    .replace(/^(?:สำหรับ|ใน|ให้)\s*/, "");
  const arg = content
    .replace(period, "")
    .replace(/^(?:ให้(?:ผม|หนู|ฉัน|เรา|ที|ด้วย)?|ที|ด้วย)$/, "")
    .trim();
  const unsure =
    /^(?:ยัง)?(?:ไม่มี(?:วิชา(?:ในใจ)?|ไอเดีย)?|ไม่รู้(?:จะลงอะไร(?:ดี)?)?|ไม่แน่ใจ|ไม่ได้เลือก)(?:เลย)?/;
  const askToChoose =
    /^(?:ช่วย|ลอง|ให้ช่วย)?(?:เลือก|จัด|แนะนำ)(?:ราย)?(?:วิชา)?(?:ให้)?(?:เลย)?$|^(?:ช่วย)?(?:เอา|ดู|เลือก|จัด|แนะนำ)?(?:วิชา)?(?:ตาม|จาก)แผน(?:การเรียน|ของฉัน)?(?:ให้)?(?:เลย)?$|^(?:เอา)?(?:วิชา)?(?:ที่)?ยังไม่ผ่าน$|^(?:choose for me|use my plan)$/i;
  const choice = arg
    .replace(unsure, "")
    .trim()
    .replace(/^(?:งั้น|ถ้างั้น)\s*/, "");
  if (
    (arg && !choice) ||
    askToChoose.test(choice) ||
    (collecting && /^(?:ได้เลย|เอาเลย|ตามนั้น|จัดเลย|ให้เลย|เลย)$/.test(choice))
  )
    return { kind: "suggestPlan", term };
  const hasCourses = /^(?:มี(?:แล้ว|อยู่แล้ว|วิชาในใจแล้ว)?|ใช่|yes)$/i.test(
    arg,
  );
  if (!arg || hasCourses || /^(?:ให้เลย|เลย)$/.test(arg))
    return { kind: "plan", arg: "", term, hasCourses };
  return {
    kind: "plan",
    arg: arg.replace(
      /^(?:อยากลง|จะลง|ขอลง|ลง|เอา|มี)\s*(?:รายวิชา|วิชา)?\s*(?=.+)/,
      "",
    ),
  };
}

// Direct read-only controls stay in the browser even during course search.
// Require a personal inventory or a standalone timetable request. Course
// names, proposed changes and availability filters go to their own routes.
function asksForTimetable(q) {
  const compact = q.replace(/[\s,，]+/gu, "");
  const request = compact.match(
    /^(?:งั้น|แล้ว)?(?:ตอนนี้)?(?:รบกวน|ช่วย|อยาก|ขอ)?(?:ช่วย)?(?:ดู|เปิด|เช็ก|เช็ค|แสดง|สรุป)?ตาราง(?:เรียน)?(?:ของ)?(?:ฉัน|ผม|เรา|หนู)?/u,
  );
  const rest = compact
    .slice(request?.[0].length || 0)
    .replace(/^(?:ให้หน่อย|หน่อย|ให้ดู|ที|ด้วย|นะครับ|ครับ|ค่ะ|คะ)*/u, "")
    .replace(/(?:ได้ไหม|ได้มั้ย|ที|ด้วย|บ้างนะ|นะ|หน่อย)+$/u, "");
  if (request && /^(?:ตอนนี้|ที่บันทึกไว้|ปัจจุบัน|เทอมนี้)?$/u.test(rest))
    return true;
  const inventory =
    /^(?:ตอนนี้|เทอมนี้)?(?:ในตาราง(?:เรียน)?(?:ของฉัน|ของผม)?|เรา|ผม|ฉัน|หนู)?(?:มี|ลง|ลงทะเบียน|ใส่|เพิ่ม|เลือก)(?:ราย)?(?:วิชา|ตัว)?(?:อะไร|ไหน|กี่วิชา|กี่ตัว)(?:ไว้|ไป|แล้ว|ในตาราง|บ้าง)*$/u;
  if (
    inventory.test(rest) &&
    (request || /ในตาราง|(?:ลง|เพิ่ม|เลือก).*(?:ไว้|ไป|แล้ว)/u.test(rest))
  )
    return true;
  return /^(?:(?:show|open|view|check)(?: me)? )?my (?:current |saved )?(?:timetable|schedule)(?: please)?$|^what(?:'s| is| courses are) (?:on|in) my (?:timetable|schedule)$/i.test(
    q,
  );
}

export function command(text, previous) {
  const q = text
    .trim()
    .replace(/(?:ให้หน่อย|หน่อย|นะครับ|นะคะ|ครับ|ค่ะ|คะ|คับ|[?？!]|\s)+$/g, "")
    .trim();
  if (/^(?:ยกเลิก|ไม่เอาแล้ว|cancel)$/i.test(q)) return { kind: "cancel" };
  if (/^(?:เริ่มใหม่|เริ่มบทสนทนาใหม่|reset)$/i.test(q))
    return { kind: "reset" };
  if (asksForTimetable(q)) return { kind: "list" };
  if (
    /^(?:ขอ|ช่วย)?(?:หา|แนะนำ|ค้นหา)?(?:วิชา)?\s*(?:ge|เจนเอด|ศึกษาทั่วไป)\s*(?:เพิ่ม)?\s*(?:ที่)?(?:ไม่ชน|ตาม|จาก|ใช้|ให้เข้ากับ).*ตาราง|^find ge using my timetable/i.test(
      q,
    )
  )
    return { kind: "fit" };
  if (
    /^(?:เก็บวิชา ge ให้ครบ|ดูสมรรถนะ|ดูวิชา\s*ge\s*ตามสมรรถนะ|ค้นหาตามสมรรถนะ|หา ge ตามสมรรถนะ|browse ge by competency|สมรรถนะ(?: 67)?)$/i.test(
      q,
    )
  )
    return { kind: "competency" };
  if (
    /^(?:หาวิชาที่ตรงใจ|หาวิชาในเวลาว่าง|มีวิชาในใจแล้ว)$/.test(q) &&
    !(q === "มีวิชาในใจแล้ว" && previous?.action === "plan")
  )
    return { kind: "starter", title: q };
  const pick = q.match(
    /^(?:เพิ่ม|เอา)(?:วิชา|ตัว|ข้อ)?(?:ที่)?\s*(แรก|[1-9]\d?)(?:เข้าตาราง)?$/,
  );
  if (pick)
    return { kind: "pick", index: pick[1] === "แรก" ? 0 : Number(pick[1]) - 1 };
  const match = q.match(
    /^(?:ช่วย|ขอ|อยาก)?((?:เพิ่ม|ใส่)(?:ราย)?วิชา|(?:เพิ่ม|ใส่)(?:เข้า|ลง|ใน)ตาราง(?:เรียน)?|ลงทะเบียนไว้แล้ว|ลบ(?:ราย)?วิชา|เอาออกจากตาราง|add course|remove course)\s*(.*)$/i,
  );
  if (match) {
    const kind = /ลบ|เอาออก|remove/i.test(match[1]) ? "remove" : "add";
    return {
      kind,
      arg: match[2]
        .replace(/\s*(?:เข้า|ลงใน|ลง|ใน|ออกจาก)ตาราง(?:เรียน)?$/, "")
        .trim(),
    };
  }
  const schedule = scheduleCommand(q, previous);
  if (schedule) return schedule;
  if (!previous) return null;
  if (previous.kind === "collect") return { kind: previous.action, arg: q };
  if (previous.kind === "choose" && number.test(q))
    return { kind: "select", index: Number(q.match(number)[1]) - 1 };
  if (
    previous.kind === "confirm" &&
    /^(?:ยืนยัน(?:เพิ่ม|ลบ|ตาราง)?|ตกลง|confirm)$/i.test(q)
  )
    return { kind: "confirm" };
  return null;
}

export function timetableReply(table, l) {
  if (table.ready === false)
    return {
      text: l(
        "กำลังโหลดตารางเรียนครับ ลองอีกครั้งสักครู่",
        "Your timetable is loading. Please try again shortly.",
      ),
    };
  return {
    scope: "timetable",
    showTimetable: table.items.length > 0,
    text: table.items.length
      ? l("นี่คือตารางเรียนตอนนี้ครับ", "Here’s your current timetable.")
      : l(
          "ยังไม่มีวิชาในตารางครับ พิมพ์ “เพิ่มวิชา” ตามด้วยชื่อหรือรหัสได้เลย",
          "Your timetable is empty. Type add course followed by a name or code.",
        ),
  };
}

async function lookupCourses(query, signal) {
  const { results, has_more } = await discover({
    query,
    mode: "keyword",
    filters: {},
    signal,
  });
  // Exact title matches sort first. Once a partial match appears we have
  // the complete set of exact matches, even for a paginated keyword search.
  const lower = query.toLowerCase();
  const literal = results.filter((c) =>
    [c.subject_name_th, c.subject_name_en].some(
      (name) => name?.toLowerCase() === lower,
    ),
  );
  const pool = literal.length ? literal : results;
  return {
    literal: !!literal.length,
    incomplete: has_more && pool.length === results.length,
    matches: pool.filter(
      (c) =>
        c.campus === "บางเขน" &&
        (/^\d{8}(?:-\d{2})?$/.test(query) ||
          [c.subject_name_th, c.subject_name_en, c.subject_code].some((value) =>
            value?.toLowerCase().includes(lower),
          )),
    ),
  };
}

export async function runCommand(cmd, previous, table, report, l, signal) {
  const reply = (text, action) => ({ text, action });
  const show = ({ course, section }) =>
    course.subject_name_th +
    " (" +
    course.subject_code +
    ") " +
    l("หมู่ ", "section ") +
    section.section_code +
    " " +
    meetingsText(section, l);
  if (cmd.kind === "cancel")
    return reply(
      l(
        "ยกเลิกแล้วครับ ตารางยังเหมือนเดิม",
        "Cancelled. Your timetable is unchanged.",
      ),
    );
  if (cmd.kind === "list") return timetableReply(table, l);
  if (cmd.kind === "confirm") {
    const saved = previous.remove
      ? await table.remove(previous.remove)
      : await table.addPlan(previous.plan);
    return {
      showTimetable: Boolean(saved),
      text: saved
        ? l(
            "อัปเดตตารางในแอปแล้วครับ ยังไม่มีการเปลี่ยนทะเบียนจริงใน MyKU",
            "Updated your app timetable only. MyKU enrollment is unchanged.",
          )
        : l(
            "ยังบันทึกไม่ได้ครับ ตรวจเวลาชน วิชาซ้ำ และเพดานหน่วยกิตก่อน",
            "Could not save. Check conflicts, duplicates and credits.",
          ),
    };
  }
  if (cmd.kind === "remove") {
    const rows = (table.catalogItems || table.items).filter(
      (x) => x.source !== "KU-EDU",
    );
    const candidates = rows.map(({ course: c }) => ({
      code: c.subject_code,
      name: c.subject_name_th,
      name_en: c.subject_name_en,
    }));
    const { course } = resolvePlanCourse(cmd.arg, candidates);
    if (!course)
      return reply(
        l(
          "กรุณาระบุรหัสวิชาเดียวในตารางที่วางแผนไว้ ผมลบทะเบียนจริงไม่ได้ครับ",
          "Specify one planned course code. Official enrollments cannot be removed.",
        ),
        { kind: "collect", action: "remove" },
      );
    return reply(
      l(
        "ต้องการลบ " +
          course.name +
          " (" +
          course.code +
          ") ออกจากตารางในแอป พิมพ์ ยืนยัน หรือ ยกเลิก",
        "Remove " + course.code + " from this app? Type confirm or cancel.",
      ),
      { kind: "confirm", remove: course.code },
    );
  }
  const selecting = cmd.kind === "select";
  const action = selecting ? previous.action : cmd.kind;
  const limits = (selecting ? previous.limits : cmd.limits) || {};
  const skipSections = cmd.skipSections || [];
  if (cmd.kind === "plan" && !cmd.arg) {
    const prompt = cmd.hasCourses
      ? l(
          "มีวิชาไหนบ้างครับ? ส่งชื่อหรือรหัสมาได้เลย ผมจะลองจัดหมู่ที่เวลาไม่ชนกันให้ครับ",
          "Which courses? Send course names or codes and I’ll look for sections that fit.",
        )
      : l(
          "ได้ครับ " +
            (cmd.term || "เทอมนี้") +
            "มีวิชาที่อยากลงอยู่แล้วไหมครับ? ส่งชื่อหรือรหัสวิชามาได้เลย ถ้ายังไม่มี ผมช่วยเลือกจากวิชาที่ยังขาดในแผนการเรียนให้ได้ครับ",
          "Sure! Do you already have courses in mind? Send course names or codes, or say “choose for me” to use your degree plan.",
        );
    return reply(prompt, { kind: "collect", action: "plan", term: cmd.term });
  }
  if (!selecting && !cmd.arg)
    return reply(
      l(
        "พิมพ์ชื่อหรือรหัสวิชาได้เลยครับ ถ้ามีหลายตัวคั่นด้วยเครื่องหมายจุลภาค เช่น 01219114 หมู่ 1, 01219116",
        "Send course names or codes separated by commas. You can include section numbers.",
      ),
      { kind: "collect", action: cmd.kind },
    );
  const rows = selecting ? [...previous.rows] : [];
  const pending = selecting
    ? [...previous.pending]
    : cmd.courses ||
      cmd.arg
        .split(/[,，\n]|\s+(?:และ|กับ)\s+|\s+(?=\d{8}(?:-|\s|$))/)
        .map((s) => s.trim())
        .filter(Boolean);
  if (!selecting && (!pending.length || pending.length > 8))
    return reply(l("ระบุครั้งละ 1–8 วิชาครับ", "Enter 1–8 courses."));
  if (selecting) {
    const row = previous.options[cmd.index];
    if (!row)
      return reply(
        l("เลือกหมายเลขที่แสดงครับ", "Choose a listed number."),
        previous,
      );
    rows.push(row);
  }
  const excluded = new Set(report ? omittedSubjects(report) : []);
  while (pending.length) {
    const term = pending.shift();
    const suffix = term.match(
      /\s*(?:หมู่(?:เรียน)?|section|sec\.?)\s*[:#]?\s*(\d+)$/i,
    );
    const query = (suffix ? term.slice(0, suffix.index) : term)
      .trim()
      .replace(/\s+/g, " ");
    if (!query)
      return reply(
        l(
          "ขอชื่อวิชาพร้อมหมู่เรียนครับ",
          "Include the course with the section.",
        ),
      );
    const resolved = report ? resolvePlanCourse(query, report.courses) : null;
    const catalogCode =
      resolved?.course?.catalog_code || resolved?.course?.code;
    // Expand known aliases before querying. A short numeric alias would
    // otherwise retrieve unrelated codes containing the same digit.
    const [lookup, alternative] = catalogCode
      ? [catalogCode]
      : catalogQueries(query);
    let page = await lookupCourses(lookup, signal);
    if (
      !page.literal &&
      alternative &&
      lookup.toLowerCase() !== alternative.toLowerCase()
    ) {
      const expanded = await lookupCourses(alternative, signal);
      if (expanded.literal) page = expanded;
    }
    let matches = page.matches;
    const names = matches.map((c) => ({
      name: c.subject_name_th,
      name_en: c.subject_name_en,
      code: c.subject_code,
    }));
    const exact = resolvePlanCourse(query, names).candidates.map((c) => c.code);
    if (exact.length)
      matches = matches.filter((c) => exact.includes(c.subject_code));
    if (!matches.length || (!catalogCode && lookup !== query && !exact.length))
      return reply(
        l(
          "ผมยังหาวิชา “" +
            query +
            "” ไม่เจอครับ จำชื่อเต็มหรือรหัสวิชาได้ไหมครับ?",
          "No match for " + query + ". Try its code.",
        ),
        { kind: "collect", action },
      );
    if (page.incomplete && !matches.some((c) => c.subject_code === lookup))
      return reply(
        l(
          "พบหลายวิชา กรุณาระบุรหัสให้ละเอียดขึ้นครับ",
          "Too many matches. Use a more specific course code.",
        ),
      );
    const bases = new Set(matches.map((c) => c.subject_code.split("-")[0]));
    const existing =
      bases.size === 1 &&
      table.items.find(({ course }) =>
        bases.has(course.subject_code.split("-")[0]),
      );
    if (existing && action === "add") {
      return {
        scope: "timetable",
        showTimetable: true,
        text: l(
          "มีวิชานี้ในตารางแล้วครับ " +
            show(existing) +
            " ผมคงตารางเดิมไว้ให้ครับ",
          "Already on your timetable: " + show(existing) + ". No changes made.",
        ),
      };
    }
    matches = matches.filter(
      (c) => !excluded.has(c.subject_code.split("-")[0]),
    );
    if (!matches.length)
      return reply(
        l(
          "วิชานี้ผ่านแล้ว กำลังเรียนอยู่ หรือยังมีเงื่อนไขที่ต้องตรวจครับ",
          "This course is already completed, enrolled or has unmet conditions.",
        ),
      );
    const candidates = matches.map((course) => ({
      ...course,
      sections: requiredSections(course).filter(
        (s) => fitsLimits(s, limits) && !skipSections.includes(s.section_id),
      ),
    }));
    if (
      matches.some((c) => requiredSections(c).length) &&
      !candidates.some((c) =>
        c.sections.some((s) => !suffix || s.section_code === suffix[1]),
      ) &&
      (!suffix ||
        matches.some((c) =>
          requiredSections(c).some((s) => s.section_code === suffix[1]),
        ))
    )
      return reply(
        l(
          "หมู่ที่ขอยังไม่ตรงกับเวลาที่สะดวกครับ อยากให้ผมลองหาหมู่อื่น หรือปรับวันเวลาให้ไหมครับ?",
          "No section fits those times. Try another section or change the time window?",
        ),
      );
    const options = candidates.flatMap((course) => {
      const sections = requiredSections(course).filter(
        (s) => !suffix || s.section_code === suffix[1],
      );
      if (action === "plan" && !suffix && sections.length)
        return [{ course, locked: "" }];
      return sections.map((section) => ({
        course,
        locked: section.section_id,
        section,
      }));
    });
    if (!options.length || options.length > 12)
      return reply(
        l(
          "ระบุรหัสและหมู่เรียนที่มีข้อมูลเวลาครบของ " +
            query +
            " อีกครั้งครับ",
          "Specify the code and a section with complete times for " + query,
        ),
      );
    if (options.length > 1)
      return reply(
        [
          l("เลือกหมายเลขที่ต้องการครับ", "Choose a number."),
          ...options.map(
            (row, i) =>
              i +
              1 +
              ". " +
              (row.section
                ? show(row)
                : row.course.subject_code + " " + row.course.subject_name_th),
          ),
        ].join("\n"),
        { kind: "choose", rows, pending, options, action, limits },
      );
    rows.push(options[0]);
  }
  if (table.items.some((x) => !x.section.schedule_complete))
    return reply(
      l(
        "ยังมีวิชาที่เวลาเรียนไม่ครบ จึงตรวจเวลาชนไม่ได้ครับ",
        "Some class times are missing. I can’t check conflicts yet.",
      ),
    );
  const total = [...table.items, ...rows].reduce(
    (sum, r) => sum + (r.course.credits || 0),
    0,
  );
  if (
    total >
    Math.min(
      limits.credits ?? Infinity,
      table.metadata?.max_credits ?? Infinity,
    )
  )
    return reply(
      l(
        "รวมแล้วเกินจำนวนหน่วยกิตที่กำหนดครับ อยากเก็บวิชาไหนไว้ก่อนครับ?",
        "These courses exceed the credit limit. Which would you keep?",
      ),
    );
  const plan = arrangeRequired(rows, table.items);
  if (!plan)
    return reply(
      l(
        "จัดลงตารางไม่ได้ครับ มีวิชาซ้ำหรือเวลาเรียนชนกัน",
        "Duplicate courses or conflicting times prevent this plan.",
      ),
    );
  return reply(
    [
      ...plan.map(show),
      l(
        "พิมพ์ ยืนยัน เพื่อเพิ่มในตารางของแอป หรือ ยกเลิก ไม่มีการลงทะเบียนกับ MyKU",
        "Type confirm to add to the app timetable or cancel. MyKU is unchanged.",
      ),
    ].join("\n"),
    { kind: "confirm", plan },
  );
}
