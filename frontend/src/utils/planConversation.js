import { scenarioIntent } from "./degreeScenarios";
import { sampleRequested } from "./adviser";

// Only the academic period belongs in chat. Credentials stay in ConnectPlan.
export function chatTerm(text) {
  const q = text.replace(/[๐-๙]/g, (v) => String(v.charCodeAt(0) - 3664));
  const year = q.match(/(?:^|\D)(25\d\d)(?!\d)/)?.[1];
  const term = q.match(
    /(?:เทอม|ภาค(?:เรียน)?|semester|term)\s*(?:ที่\s*)?([123])(?!\d)|(?:^|\s)([123])\s*[/-]\s*(?:25)?\d\d(?!\d)/i,
  );
  const semester =
    term?.[1] ||
    term?.[2] ||
    q.trim().match(/^([123])(?:\s*(?:ครับ|ค่ะ|คับ))?$/)?.[1] ||
    (/ซัมเมอร์|ฤดูร้อน|summer/i.test(q)
      ? "3"
      : /ภาคต้น|เทอมต้น/.test(q)
        ? "1"
        : /ภาคปลาย|เทอมปลาย/.test(q)
          ? "2"
          : "");
  const short = q.match(/[123]\s*[/-]\s*(\d\d)(?!\d)/)?.[1];
  return { semester, year: year || (short ? "25" + short : "") };
}

export function planPrompt(question, enabled, l) {
  const { grade } = scenarioIntent(question);
  const intro = grade
    ? [
        grade === "F"
          ? l(
              "ได้ F วิชาเดียวก็ยังมีโอกาสจบตามแผนครับ ต้องดูก่อนว่าเปิดให้เรียนซ้ำเมื่อไหร่ แล้วมีวิชาไหนต้องรอให้ผ่านตัวนี้ก่อนบ้าง",
              "An F doesn’t automatically mean another year. For a required course, the key is when you can retake it before later courses.",
            )
          : l(
              "ถอนแล้วจะจบช้าหรือเปล่า ขึ้นอยู่กับว่าต้องกลับมาเก็บวิชานี้เมื่อไหร่ และมีวิชาไหนต้องรอให้ผ่านก่อนครับ",
              "A withdrawal may affect your timeline if you need to retake this course before others.",
            ),
        l(
          "ตัวนี้เป็นวิชาบังคับหรือวิชาเลือกครับ?",
          "Is it a required course or an elective?",
        ),
      ].join("\n")
    : "";
  const prompt = enabled
    ? grade
      ? l(
          "ถ้าอยากให้ผมดูจากผลการเรียนจริง พิมพ์เทอมที่ต้องการเช็กได้เลย เช่น “เทอม 2/2569”",
          "To check your record, tell me the term, e.g. “2/2569”.",
        )
      : l(
          "อยากให้ผมเช็กจากผลการเรียนเทอมไหนครับ? พิมพ์เทอมที่กำลังวางแผน เช่น “2/2569” ผมจะใช้เกรดก่อนเทอมนั้นกับวิชาที่ลงอยู่ครับ",
          "Which term are you planning for? Type e.g. “2/2569”. I’ll use earlier grades and that term’s enrollment.",
        )
    : l(
        "ตอนนี้ยังเชื่อมเกรดจริงไม่ได้ครับ ถ้าอยากลองด้วยแผนสมมติ พิมพ์ “เดโม” ได้เลย",
        "I can’t access your record right now. Type “demo” to try a fictional plan.",
      );
  return {
    text: [intro, prompt].filter(Boolean).join("\n\n"),
    planPrompt: { question, grade },
  };
}

export function planFollowUp(pending, reply, enabled, l) {
  const { question, grade } = pending;
  const q = reply.trim();
  if (/^(?:ยกเลิก|ไม่เอาแล้ว|cancel)$/i.test(q))
    return {
      text: l("ได้ครับ คุยเรื่องอื่นต่อได้เลย", "Okay, we can move on."),
    };
  const { semester, year } = chatTerm(q);
  if (scenarioIntent(q).grade && !sampleRequested(q)) return null;
  if (/^(?:เทอม|ภาคเรียน|term|semester)\s*\d/i.test(q) && !semester)
    return {
      text: l(
        "เลือกเทอม 1 เทอม 2 หรือฤดูร้อนครับ เช่น 2/2569",
        "Choose term 1, 2 or summer, e.g. 2/2569.",
      ),
      planPrompt: pending,
    };
  if (sampleRequested(q) || /^ตัวอย่าง$/.test(q)) return { sample: true };
  // An answer about summer offerings is not a request to load summer grades.
  if (
    pending.offering &&
    !year &&
    !/^(?:ใช้|ดู|เชื่อม|เช็ก|เช็ค)|ผลการเรียน|เกรดจริง/.test(q)
  ) {
    const reply = offeringReply(pending, q, l);
    if (reply) return reply;
  }
  if (
    semester ||
    /^(?:ใช้|ดู|เชื่อม|เช็ก|เช็ค)?(?:แผนของฉัน|เกรดจริง|ผลการเรียนจริง|ข้อมูลจริง|แผนจริง|เทอมนี้|my plan|my grades|this term)/i.test(
      q,
    )
  ) {
    if (!enabled) return planPrompt(question, false, l);
    return {
      connect: { question, semester, year },
      text: l(
        "กรอกข้อมูลในช่องส่วนตัวด้านล่างได้เลยครับ พอเชื่อมแล้วผมจะตอบคำถามเดิมให้ต่อทันที",
        "Use the private fields below. I’ll pick up your original question automatically.",
      ),
    };
  }
  if (!grade) return null;
  const required = /บังคับ|วิชาแกน|วิชาหลัก|ตัวหลัก|required|compulsory/i.test(
    q,
  );
  const elective = /วิชาเลือก|ตัวเลือก|^เลือก|elective/i.test(q);
  const regular =
    /ทุกเทอม|ทุกภาค|เทอมหน้าเปิด|เปิดเทอมหน้า|every term|every semester/i.test(
      q,
    );
  const annual =
    /ปีละ(?:ครั้ง|หน|เทอม|1|หนึ่ง)|ปีละครั้ง|ปีหน้า|once a year|annual/i.test(
      q,
    );
  const unsure = /ไม่รู้|ไม่แน่ใจ|ไม่ทราบ|ไม่ชัวร์|not sure/i.test(q);
  const follow = { ...pending, required: required || pending.required };
  if ((elective && !required) || /ไม่(?:ใช่)?(?:วิชา)?บังคับ/.test(q))
    return {
      text: l(
        "ถ้าเป็นวิชาเลือก ลองเช็กว่ามีตัวอื่นในหมวดเดียวกันที่นับแทนได้ไหมครับ ถ้าเก็บหน่วยกิตได้ครบตามแผน ก็อาจจบตามเดิมได้ อยากให้ช่วยดูวิชาแทนจากแผนจริง พิมพ์เทอม เช่น 2/2569 ได้เลย",
        "For an elective, check whether another course in the same group can count instead. If you meet the credits on schedule you may still graduate on time. Enter a term to check your plan.",
      ),
      planPrompt: { ...pending, required: false },
    };
  if (
    pending.required &&
    /^(?:ไม่รู้|ไม่แน่ใจ|ไม่ทราบ|ไม่ชัวร์|not sure)/i.test(q)
  )
    return {
      text: l(
        "ลองดูประวัติเปิดสอนหรือถามภาควิชาว่าเทอมหน้าเปิดไหมครับ ถ้าเปิดทันก็อาจเก็บวิชาต่อเนื่องได้ตามแผน",
        "Check the next offering with your department. If you can retake it soon, later courses may still fit.",
      ),
      planPrompt: pending,
    };
  if (regular || annual)
    return {
      text: annual
        ? l(
            "ถ้าเปิดปีละครั้ง อาจต้องรอถึงปีหน้าถึงจะเก็บตัวนี้ได้ครับ แต่ปีจบจะเลื่อนหรือเปล่ายังขึ้นกับวิชาต่อเนื่องและเวลาที่เหลือ ลองเช็กกับภาควิชาว่ามีเปิดซัมเมอร์หรือมีวิชาเทียบแทนได้ไหม",
            "An annual offering may mean waiting until next year to retake it. Graduation depends on later courses and your remaining time. Ask about summer or equivalent courses.",
          )
        : l(
            "ถ้าเปิดทุกเทอม ลองวางตัวนี้ไว้เทอมหน้า แล้วเช็กว่าวิชาที่ต้องรอให้ผ่านยังลงทันก่อนจบไหมครับ ยังสรุปไม่ได้ว่าต้องเพิ่มปีจากข้อมูลแค่นี้",
            "If offered every term, try scheduling it next term and check whether dependent courses still fit before graduation.",
          ),
      planPrompt: {
        ...follow,
        offering: annual ? "annual" : "regular",
        askingDependency: false,
      },
    };
  if (required)
    return {
      text: l(
        "ถ้าเป็นวิชาบังคับ ต้องเผื่อเวลาเรียนให้ผ่านครับ พอทราบไหมว่าตัวนี้เปิดทุกเทอมหรือปีละครั้ง?",
        "For a required course, allow time to pass it. Is it offered every term or once a year?",
      ),
      planPrompt: follow,
    };
  if (unsure || scenarioIntent(q).delay || scenarioIntent(q).impact)
    return {
      text: l(
        "ตอนนี้ยังบอกจำนวนปีไม่ได้ครับ ต้องดูว่าตัวนี้เปิดอีกเมื่อไหร่และมีวิชาต่อเนื่องไหม ถ้าจะให้เช็กผลการเรียน พิมพ์เทอม เช่น 2/2569 ได้เลยครับ",
        "I can’t estimate years without the next offering and prerequisites. Enter a term like 2/2569 to check your record.",
      ),
      planPrompt: pending,
    };
  return null;
}

function offeringReply(pending, q, l) {
  const annual = pending.offering === "annual";
  const unsure = /ไม่แน่ใจ|ไม่ชัวร์|ไม่รู้|ไม่ทราบ|not sure/i.test(q);
  if (
    /^(?:อยาก(?:หา|เรียน)|สนใจ|หา(?:ราย)?วิชา|แนะนำ|มี(?:ราย)?วิชาอะไร|ค้นหา|find |search |recommend )/i.test(
      q,
    )
  )
    return null;
  if (pending.askingDependency) {
    const none = /^(?:ไม่น่ามี|ไม่มี|ไม่ต้อง|ไม่ใช่|no\b)/i.test(q);
    const dependent = /^(?:ใช่|มี|ต้องผ่าน|yes\b)/i.test(q);
    if (none || dependent || unsure) {
      const text = none
        ? l(
            "ถ้าไม่มีวิชาอื่นต้องรอตัวนี้ ลองเทียบรอบที่เรียนซ้ำได้กับเทอมที่ตั้งใจจบครับ ถ้าเก็บทันและหน่วยกิตครบ ก็ยังมีโอกาสจบตามเดิมครับ",
            "If nothing depends on it, check whether you can retake it before your planned final term. You may still finish on time.",
          )
        : dependent
          ? l(
              "งั้นลองไล่จากเทอมที่กลับมาเก็บวิชานี้ได้ แล้วดูว่าวิชาต่อเนื่องเปิดครั้งถัดไปเมื่อไหร่ครับ ถ้ารอบนั้นเลยเทอมที่ตั้งใจจบ ก็มีโอกาสจบช้า แต่ยังบอกจำนวนปีแน่นอนไม่ได้",
              "Check the next offering of the dependent course after your retake. If that falls beyond your final term, graduation could be delayed.",
            )
          : l(
              "ลองดูช่องวิชาบังคับก่อนของวิชาที่จะลงเทอมหน้าครับ ระหว่างนี้วางแผนเก็บตัวที่เรียนได้เลยไว้ก่อน จะได้ไม่เสียเวลาไปรอทั้งเทอม",
              "Check the prerequisites of next term’s courses. Meanwhile, plan courses you can take independently.",
            );
      return { text, planPrompt: { ...pending, askingDependency: false } };
    }
  }
  const unavailable =
    /(?:ไม่(?:น่า|ได้|มี|ค่อย)?|คงไม่|ไม่น่าจะ|น่าจะไม่|คงจะไม่|ไม่มีทาง).{0,8}เปิด|เปิด(?:ไม่ได้|ไม่ทัน)|ไม่มีซัมเมอร์|ไม่มีรอบ|ไม่มีตัวแทน|ไม่จัดสอน|ไม่มีวิชาเทียบ|won['’]t (?:be )?offer|unlikely|not offered/i.test(
      q,
    );
  if (
    !unavailable &&
    !(
      annual &&
      (unsure ||
        /^(?:ไม่มี|ไม่ได้|ไม่น่า|คงไม่|no\b)(?:ครับ|ค่ะ|นะ|หรอก|อะ)?$/i.test(q))
    )
  )
    return null;
  const text = annual
    ? l(
        "ถ้าซัมเมอร์ไม่เปิด ก็อาจต้องรอเรียนซ้ำปีหน้าครับ แต่ยังไม่แน่ว่าจะจบช้าไปทั้งปี มีวิชาไหนที่ต้องผ่านตัวนี้ก่อนถึงจะลงได้บ้างครับ?",
        "If there’s no summer section, plan for next year’s offering. You can work on other courses in the meantime. Does any later course require this one?",
      )
    : l(
        "ถ้าเทอมหน้าไม่เปิด ลองกันวิชาที่เรียนได้เลยไว้ลงก่อนครับ มีวิชาที่ต้องรอให้ผ่านตัวนี้ก่อนถึงจะลงได้ไหมครับ?",
        "If it’s unavailable next term, consider independent courses first. Does anything require this course?",
      );
  return { text, planPrompt: { ...pending, askingDependency: true } };
}
