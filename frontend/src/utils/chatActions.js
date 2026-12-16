import { discover } from "../services/courseApi";
import { arrangeRequired, requiredSections } from "./arrangeRequired";
import { resolvePlanCourse } from "./degreePlan";
import { omittedSubjects } from "./adviser";

const number = /^(?:ตัว(?:ที่)?|ข้อ|option)?\s*(\d{1,2})$/i;
export function command(text, previous) {
  const q = text
    .trim()
    .replace(/(?:ให้หน่อย|หน่อย|ครับ|ค่ะ|นะครับ|นะคะ|[?？])+$/g, "")
    .trim();
  if (/^(?:ยกเลิก|ไม่เอาแล้ว|cancel)$/i.test(q)) return { kind: "cancel" };
  if (/^(?:เริ่มใหม่|เริ่มบทสนทนาใหม่|reset)$/i.test(q))
    return { kind: "reset" };
  if (
    /^(?:ขอ)?(?:ดู|เปิด|เช็ก|เช็ค)?ตาราง(?:เรียน)?(?:ของฉัน|ของผม|ของเรา)?$|^my timetable$/i.test(
      q,
    )
  )
    return { kind: "list" };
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
  if (/^(?:หาวิชาที่ตรงใจ|หาวิชาในเวลาว่าง|มีวิชาในใจแล้ว)$/.test(q))
    return { kind: "starter", title: q };
  const pick = q.match(
    /^(?:เพิ่ม|เอา)(?:วิชา|ตัว|ข้อ)?(?:ที่)?\s*(แรก|[1-9]\d?)(?:เข้าตาราง)?$/,
  );
  if (pick)
    return { kind: "pick", index: pick[1] === "แรก" ? 0 : Number(pick[1]) - 1 };
  const match = q.match(
    /^(?:ช่วย|ขอ|อยาก)?(เพิ่ม(?:ราย)?วิชา|เพิ่มเข้าตาราง|เพิ่มในตาราง|จัดตาราง(?:เรียน)?(?:ก่อนลงทะเบียน)?|วางแผนก่อนลงทะเบียน|จัดหมู่เรียน|ลงทะเบียนไว้แล้ว|ลบ(?:ราย)?วิชา|เอาออกจากตาราง|add course|plan before registration|remove course)\s*(.*)$/i,
  );
  if (match) {
    const kind = /ลบ|เอาออก|remove/i.test(match[1])
      ? "remove"
      : /จัด|วางแผน|plan/i.test(match[1])
        ? "plan"
        : "add";
    return {
      kind,
      arg: match[2].replace(/\s*(?:เข้าตาราง|ในตาราง|ออกจากตาราง)$/, ""),
    };
  }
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
    section.time_slots
      .map((t) => t.day + " " + t.start + "–" + t.end)
      .join(", ");
  if (cmd.kind === "cancel")
    return reply(
      l(
        "ยกเลิกแล้วครับ ตารางยังเหมือนเดิม",
        "Cancelled. Your timetable is unchanged.",
      ),
    );
  if (cmd.kind === "list")
    return table.items.length
      ? {
          text: l(
            "นี่คือตารางเรียนตอนนี้ครับ",
            "Here’s your current timetable.",
          ),
          showTimetable: true,
        }
      : reply(
          l(
            "ยังไม่มีวิชาในตาราง พิมพ์ “เพิ่มวิชา” ตามด้วยชื่อหรือรหัสได้เลยครับ",
            "Your timetable is empty. Type add course followed by a name or code.",
          ),
        );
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
    : cmd.arg
        .split(/[,，\n]|\s+และ\s+|\s+(?=\d{8}(?:-|\s|$))/)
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
    const query = suffix ? term.slice(0, suffix.index).trim() : term;
    if (!query)
      return reply(
        l(
          "ขอชื่อวิชาพร้อมหมู่เรียนครับ",
          "Include the course with the section.",
        ),
      );
    const resolved = report ? resolvePlanCourse(query, report.courses) : null;
    const lookup =
      resolved?.course?.catalog_code ||
      resolved?.course?.code ||
      (/^(?:คอม|คอมโปร|คอมพิวเตอร์โปรแกรมมิ่ง)\s*[1-4๑-๔]$/.test(query)
        ? "Computer Programming"
        : query);
    const { results, has_more } = await discover({
      query: lookup,
      mode: "keyword",
      filters: {},
      signal,
    });
    let matches = results.filter((c) => c.campus === "บางเขน");
    const names = matches.map((c) => ({
      name: c.subject_name_th,
      name_en: c.subject_name_en,
      code: c.subject_code,
    }));
    const exact = resolvePlanCourse(query, names).candidates.map((c) => c.code);
    if (exact.length)
      matches = matches.filter((c) => exact.includes(c.subject_code));
    if (!matches.length || (lookup === "Computer Programming" && !exact.length))
      return reply(
        l(
          "ยังจับคู่ " + query + " ไม่ได้ครับ ลองระบุรหัสวิชา",
          "No match for " + query + ". Try its code.",
        ),
      );
    if (has_more && !matches.some((c) => c.subject_code === lookup))
      return reply(
        l(
          "พบหลายวิชา กรุณาระบุรหัสให้ละเอียดขึ้นครับ",
          "Too many matches. Use a more specific course code.",
        ),
      );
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
    const action = selecting ? previous.action : cmd.kind;
    const options = matches.flatMap((course) => {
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
        { kind: "choose", rows, pending, options, action },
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
