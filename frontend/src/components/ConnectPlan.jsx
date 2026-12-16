import { useState, useEffect, useId } from "react";
import { api } from "../services/courseApi";

export default function ConnectPlan({
  student,
  sample = false,
  period,
  onLoad,
  cancel,
  l,
  controllerRef,
}) {
  useEffect(() => () => controllerRef.current?.abort(), [controllerRef]);
  const accessHint = useId();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [term, setTerm] = useState(period?.semester || "");
  const [year, setYear] = useState(
    period?.year || String(new Date().getFullYear() + 543),
  );
  if (!sample && student?.enabled && !student.authenticated)
    return (
      <p>
        <a href={student.loginUrl + "?chat=true"}>
          {l(
            "เข้าสู่ระบบ KU เพื่อดูแผนของคุณ",
            "Sign in with KU to see your plan",
          )}
        </a>{" "}
        <button onClick={cancel}>{l("ยกเลิก", "Cancel")}</button>
      </p>
    );
  const pilot = !sample && !student?.authenticated;
  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (loading) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setError("");
    setLoading(true);
    const key = String(fields.get("access") || "").trim();
    if (event.currentTarget.elements.access)
      event.currentTarget.elements.access.value = "";
    try {
      const { data } = await api.post(
        sample
          ? "/degree-plan/demo?track=coop"
          : pilot
            ? "/degree-plan/pilot"
            : "/degree-plan/student-report",
        {
          academic_year: Number(year),
          semester: Number(term),
          ...(pilot
            ? {
                student_code: fields.get("student_code"),
                consent: fields.has("consent"),
              }
            : {}),
        },
        {
          signal: controller.signal,
          headers: pilot ? { "X-Enrollment-Key": key } : {},
        },
      );
      if (controller.signal.aborted) return;
      if (
        data.sample !== sample ||
        !Array.isArray(data.courses) ||
        !Array.isArray(data.enrolled)
      )
        throw Error();
      onLoad(data);
    } catch (e) {
      if (controller.signal.aborted) return;
      if (student?.authenticated && e.response?.status === 401)
        student.expire();
      setError(
        sample
          ? l(
              "ยังโหลดแผนตัวอย่างไม่ได้ ลองใหม่อีกครั้งครับ",
              "Could not load sample data. Please retry.",
            )
          : e.response?.status === 403
            ? l(
                "ตรวจรหัสนิสิตและรหัสเข้าถึงอีกครั้งครับ รหัสอาจหมดอายุหรือไม่มีสิทธิ์ดูเกรด",
                "Check both codes. Your access may have expired or may not cover grades.",
              )
            : l(
                "ยังโหลดผลการเรียนไม่ได้ครับ ตรวจสิทธิ์และภาคเรียนแล้วลองอีกครั้ง",
                "Could not load results. Check access and term, then retry.",
              ),
      );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  return (
    <form className="plan-connect" onSubmit={submit}>
      <p>
        {sample
          ? l(
              "ลองใช้แผนสหกิจ SKE และเกรดสมมติ เลือกเทอมที่อยากวางแผนได้เลยครับ",
              "Try the SKE co-op plan with fictional grades. Choose a term.",
            )
          : l(
              "เลือกเทอมที่จะวิเคราะห์ ระบบใช้เกรดก่อนเทอมนี้และวิชาที่ลงในเทอมนี้ รหัสและเกรดจะไม่ถูกส่งให้ AI",
              "Choose the term to assess. We use earlier grades and this term’s enrollment. Credentials and grades stay out of AI prompts.",
            )}
      </p>
      <div className="plan-period">
        <label>
          {l("ปีการศึกษา พ.ศ.", "Academic year (BE)")}{" "}
          <input
            type="number"
            inputMode="numeric"
            min="2500"
            max="2700"
            required
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
        </label>
        <label>
          {l("ภาคเรียน", "Semester")}{" "}
          <select
            required
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          >
            <option value="">{l("เลือกเทอม", "Select term")}</option>
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3">{l("ฤดูร้อน", "Summer")}</option>
          </select>
        </label>
      </div>
      {pilot && (
        <>
          <label>
            {l("รหัสนิสิต 10 หลัก", "10-digit student ID")}
            <input
              name="student_code"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]{10}"
              maxLength={10}
              required
            />
          </label>
          <label>
            {l("รหัสส่วนตัวสำหรับดูผลการเรียน", "Personal grade access code")}{" "}
            <input
              type="password"
              autoComplete="off"
              name="access"
              aria-describedby={accessHint}
              minLength={32}
              maxLength={256}
              required
            />
          </label>
          <small id={accessHint}>
            {l(
              "ใช้รหัสที่ได้รับจากผู้ดูแลโครงการ กรุณาอย่าใส่รหัสผ่าน KU หรือส่งรหัสในแชต",
              "Use the code issued by the pilot administrator. Keep your KU password and codes out of chat.",
            )}
          </small>
        </>
      )}
      {!sample && (
        <label className="plan-consent">
          <input type="checkbox" name="consent" required />
          <span>
            {l(
              "ยินยอมให้ KU-PAS ดึงผลการเรียน ทะเบียน และแผนจาก KU-EDU เพื่อแนะนำวิชาในแชต เก็บรายงานในหน่วยความจำ 15 นาที ล้างได้ทุกเมื่อ",
              "Allow KU-PAS to retrieve my grades, enrollment and curriculum from KU-EDU for chat advice. The report stays in memory for 15 minutes and can be cleared anytime.",
            )}
          </span>
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="plan-actions">
        <button type="submit" disabled={loading} className="primary">
          {loading
            ? l("กำลังโหลด…", "Loading…")
            : sample
              ? l("ลองแชตด้วยแผนตัวอย่าง", "Chat with sample plan")
              : l("ใช้แผนของฉัน", "Use my plan")}
        </button>
        <button type="button" onClick={cancel}>
          {l("ยกเลิก", "Cancel")}
        </button>
      </div>
    </form>
  );
}
