// Keep the provenance of the displayed answer, including mixed schedules.
// Labels are the entire allow-list of context exposed to the intent model.
export function timetableSources(items, storage, report) {
  const sources = new Set();
  for (const item of items) {
    sources.add(
      item.source === "KU-EDU" ? (report?.sample ? "demo" : "kuedu") : storage,
    );
  }
  if (!sources.size) sources.add(storage);
  return [...sources].filter(Boolean);
}

export function answerContext(turn, table, report, items) {
  if (turn.context) return turn.context;
  const catalog = table.metadata.catalog_fallback ? "backup" : "catalog";
  if (turn.showTimetable || turn.scope === "timetable")
    return {
      topic: "timetable",
      sources: timetableSources(items, table.storage, report),
    };
  if (turn.scopeQuestion) return { topic: "clarification", sources: [] };
  if (turn.results)
    return { topic: "search", sources: turn.results.length ? [catalog] : [] };
  if (turn.action?.kind === "confirm")
    return { topic: "timetable", sources: ["proposal", catalog] };
  if (
    turn.scope === "curriculum" ||
    turn.scenario ||
    turn.scenarioAnswer ||
    turn.planPrompt
  ) {
    const source = report
      ? report.sample
        ? "demo"
        : "kuedu"
      : turn.scenarioAnswer
        ? "demo"
        : "unconnected";
    return { topic: "curriculum", sources: [source] };
  }
  if (turn.action || turn.planner)
    return { topic: "timetable", sources: ["proposal"] };
  return { topic: "other", sources: [] };
}

export const explanations = [
  "origin",
  "storage",
  "access",
  "enrollment",
  "reliability",
];

// The model chooses the question being asked. Only the local evidence can
// establish where a displayed row came from or whether it was registered.
export function explainAnswer(context, focus, l) {
  const { sources, topic } = context;
  const has = (key) => sources.includes(key);
  if (!sources.length)
    return l(
      "อยากให้ผมอธิบายที่มาของข้อมูลส่วนไหนครับ?",
      "Which information would you like me to explain?",
    );
  const local = has("browser");
  const linked = has("kuedu");
  const draft = local || has("account") || has("proposal");
  if (focus === "access" && local)
    return l(
      "ถ้าใช้เครื่องร่วมกัน คนที่เปิดเว็บนี้ด้วยโปรไฟล์เบราว์เซอร์เดียวกันอาจเห็นตารางทดลองนี้ได้ครับ",
      "Someone using the same browser profile on this device may see this draft.",
    );
  if (focus === "storage" && local)
    return l(
      "เริ่มแชทใหม่หรือปิดแล้วเปิดเว็บอีกครั้ง ตารางทดลองก็ยังอยู่ในเบราว์เซอร์เดิมครับ ถ้าเปลี่ยนเครื่อง เปลี่ยนโปรไฟล์ หรือล้างข้อมูลเว็บไซต์ ตารางนี้จะไม่ตามไปด้วย",
      "The draft survives a new chat or reopening this browser. It won’t follow you to another device or profile, and clearing site data removes it.",
    );
  if (focus === "enrollment" && draft && !linked)
    return l(
      "การจัดตารางในแอปนี้ไม่ได้ลงทะเบียนให้ครับ ถ้าจะเช็กว่าวิชาไหนลงสำเร็จแล้ว ให้ดูรายการลงทะเบียนใน MyKU",
      "Planning here does not register you for classes. Check your enrollments in MyKU.",
    );
  if (focus === "reliability" && draft && !linked && !has("proposal"))
    return l(
      "ตารางนี้ใช้วางแผนเบื้องต้นครับ หมู่เรียนและเวลาอาจเปลี่ยนได้ ก่อนลงจริงให้เช็กกับ MyKU ของเทอมนั้นอีกครั้ง",
      "This is a draft. Confirm sections and meeting times in MyKU for the relevant term.",
    );
  if (topic === "search" && focus === "reliability")
    return l(
      "ยังยืนยันไม่ได้ครับ ลองค้นรหัสวิชาใน MyKU แล้วเลือกปีและเทอมที่ต้องการ จากนั้นเช็กว่ามีหมู่เปิดสอนและเหลือที่นั่งไหมครับ",
      "I can’t confirm current availability. Look up the course code for the right year and term in MyKU, then check the sections and seats.",
    );
  if (topic === "search" && focus === "enrollment")
    return l(
      "ที่เห็นเป็นผลค้นหาครับ การเปิดดูรายวิชาหรือเพิ่มลงตารางในแอปยังไม่มีผลกับการลงทะเบียนใน MyKU",
      "These are search results. Viewing or planning classes here doesn’t register you in MyKU.",
    );
  const facts = [];
  if (linked)
    facts.push(
      topic === "curriculum"
        ? l(
            "คำแนะนำนี้อ้างอิงผลการเรียนและแผนหลักสูตรที่เชื่อมจาก KU-EDU สำหรับเทอมที่เลือกครับ",
            "The advice uses the KU-EDU record and curriculum for the selected term.",
          )
        : l(
            "ส่วนที่เป็นรายการลงทะเบียนมาจากข้อมูลที่นำเข้าจาก KU-EDU ครับ",
            "The enrolled classes were imported from KU-EDU.",
          ),
    );
  if (has("demo"))
    facts.push(
      l(
        "ส่วนนี้ใช้ข้อมูลตัวอย่างสำหรับทดลองครับ ไม่ได้ยืนยันผลการเรียนหรือการลงทะเบียนจริง",
        "This uses sample data and cannot confirm actual grades or enrollment.",
      ),
    );
  if (local)
    facts.push(
      linked || has("demo")
        ? l(
            "ส่วนวิชาที่จัดเพิ่มเก็บไว้ในเบราว์เซอร์นี้ ยังไม่ได้ลงทะเบียนผ่านแชทครับ",
            "Extra planned courses are saved in this browser only.",
          )
        : l(
            "ตารางนี้มาจากแผนทดลองที่บันทึกไว้ในเบราว์เซอร์นี้ครับ เลยเห็นได้แม้ยังไม่ได้ล็อกอิน ผมไม่ได้ดึงรายการลงทะเบียนจาก MyKU มาครับ",
            "This draft is saved in this browser, so you can see it without signing in. It wasn't retrieved from MyKU.",
          ),
    );
  if (has("account"))
    facts.push(
      l(
        "แผนที่จัดไว้บันทึกในบัญชีของแอปครับ การแก้ไขแผนไม่มีผลต่อทะเบียนใน MyKU",
        "The draft is saved in the app account. Editing it does not affect MyKU.",
      ),
    );
  if (has("unconnected"))
    facts.push(
      l(
        "เมื่อกี้ผมอธิบายวิธีวางแผนทั่วไปครับ ยังไม่ได้ใช้ผลการเรียนจริงของคุณ",
        "That was general planning guidance. I haven’t used your actual grades.",
      ),
    );
  if (has("proposal"))
    facts.push(
      l(
        "เมื่อกี้เป็นเพียงข้อเสนอครับ ยังไม่ได้เปลี่ยนตารางหรือทะเบียนจริง",
        "That was a proposal. Neither your timetable nor your enrollment has changed.",
      ),
    );
  if (has("catalog") || has("backup"))
    facts.push(
      (has("backup")
        ? l(
            "ข้อมูลมาจากสำเนารายวิชาสำรอง ซึ่งอาจเก่ากว่าข้อมูลปัจจุบันครับ",
            "This is a backup catalog and may be outdated.",
          )
        : l(
            "ผมค้นจากแค็ตตาล็อกรายวิชาของแอปครับ",
            "I used the app’s course catalog.",
          )) +
        l(
          " รายการนี้ยังยืนยันการเปิดสอนหรือที่นั่งว่างเทอมนี้ไม่ได้ ลองเช็กใน MyKU อีกครั้งครับ",
          " Confirm current offerings and seats in MyKU.",
        ),
    );
  return facts.join(" ");
}
