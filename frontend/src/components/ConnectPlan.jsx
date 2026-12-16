import { useState } from "react";
import { api } from "../services/courseApi";

export default function ConnectPlan({
  student,
  onLoad,
  cancel,
  l,
  controllerRef,
}) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [term, setTerm] = useState("");
  const [year, setYear] = useState(String(new Date().getFullYear() + 543));
  if (student?.enabled && !student.authenticated)
    return (
      <p>
        <a href={student.loginUrl}>
          {l(
            "เข้าสู่ระบบ KU เพื่อดูแผนของคุณ",
            "Sign in with KU to see your plan",
          )}
        </a>{" "}
        <button onClick={cancel}>{l("ยกเลิก", "Cancel")}</button>
      </p>
    );
  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const controller = new AbortController();
    controllerRef.current = controller;
    setError("");
    setLoading(true);
    const key = String(fields.get("access") || "").trim();
    if (event.currentTarget.elements.access)
      event.currentTarget.elements.access.value = "";
    try {
      const { data } = await api.post(
        student?.authenticated
          ? "/degree-plan/student-report"
          : "/degree-plan/report",
        { academic_year: Number(year), semester: Number(term) },
        {
          signal: controller.signal,
          headers: student?.authenticated ? {} : { "X-Enrollment-Key": key },
        },
      );
      if (controller.signal.aborted) return;
      if (
        data.sample !== false ||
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
        l(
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
        {l(
          "เลือกเทอมที่จะวิเคราะห์ ระบบใช้เกรดก่อนเทอมนี้และวิชาที่ลงในเทอมนี้ รหัสและเกรดจะไม่ถูกส่งให้ AI",
          "Choose the term to assess. We use earlier grades and this term’s enrollment. Credentials and grades stay out of AI prompts.",
        )}
      </p>
      <label>
        {l("ปีการศึกษา พ.ศ.", "Academic year (BE)")}{" "}
        <input
          type="number"
          min="2500"
          max="2700"
          required
          value={year}
          onChange={(e) => setYear(e.target.value)}
        />
      </label>
      <label>
        {l("ภาคเรียน", "Semester")}{" "}
        <select required value={term} onChange={(e) => setTerm(e.target.value)}>
          <option value="">{l("เลือกเทอม", "Select term")}</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">{l("ฤดูร้อน", "Summer")}</option>
        </select>
      </label>
      {!student?.authenticated && (
        <label>
          {l("รหัสส่วนตัวสำหรับดูผลการเรียน", "Personal grade access code")}{" "}
          <input
            type="password"
            autoComplete="off"
            name="access"
            minLength={32}
            maxLength={256}
            required
          />
        </label>
      )}
      <button type="submit" disabled={loading} className="primary">
        {l("ใช้แผนของฉัน", "Use my plan")}
      </button>
      <button type="button" onClick={cancel}>
        {l("ยกเลิก", "Cancel")}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
