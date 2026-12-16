import { useLanguage } from "../hooks/useLanguage";
import { useState, useRef, useEffect } from "react";
import { useTimetable } from "../hooks/useTimetable";
import ConnectPlan from "../components/ConnectPlan";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { errorMessage, DEMO_MODE } from "../services/courseApi";
export default function AccountPage({ register = false }) {
  const { t, language } = useLanguage();
  const l = (th, en) => (language === "th" ? th : en);
  const { student, metadata } = useTimetable();
  const [sample, setSample] = useState(false);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  const pilot = metadata.grade_access_enabled ?? metadata.enrollment_enabled;
  function leave() {
    request.current?.abort();
    navigate("/");
  }
  const { authenticate, signInDemo } = useAuth();
  const navigate = useNavigate();
  const [values, setValues] = useState({
    username: "",
    email: "",
    password: "",
    confirm: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function field(key, label, type = "text") {
    return (
      <label>
        {t(label)}
        <input
          type={type}
          value={values[key]}
          autoComplete={
            key === "password"
              ? register
                ? "new-password"
                : "current-password"
              : key === "confirm"
                ? "new-password"
                : key
          }
          minLength={
            key === "password" || key === "confirm"
              ? 10
              : key === "username"
                ? 3
                : undefined
          }
          maxLength={
            key === "password" || key === "confirm"
              ? 128
              : key === "username"
                ? 60
                : 254
          }
          pattern={key === "username" ? "[a-zA-Z0-9_.-]+" : undefined}
          required
          onChange={(e) =>
            setValues({
              ...values,
              [key]: e.target.value,
            })
          }
        />
      </label>
    );
  }
  async function submit(event) {
    event.preventDefault();
    if (register && values.password !== values.confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = {
        username: values.username,
        password: values.password,
      };
      if (register) body.email = values.email;
      await authenticate(register ? "register" : "login", body);
      navigate("/timetable");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  if (DEMO_MODE)
    return (
      <main id="main" className="account-page">
        <div className="account-card advisor-login">
          <h1>{l("วางแผนจากผลการเรียน", "Personal study advice")}</h1>
          {student.plan ? (
            <>
              <p>
                {student.plan.sample
                  ? l("กำลังใช้แผนตัวอย่าง", "Using a sample plan")
                  : l("เชื่อมผลการเรียนแล้ว", "Academic record connected")}
              </p>
              <Link className="button" to="/">
                {l("กลับไปคุยต่อ", "Back to chat")}
              </Link>
              <button onClick={student.clearPlan}>
                {l("ล้างแผนและเปลี่ยนผู้ใช้", "Clear plan and switch user")}
              </button>
            </>
          ) : (
            <>
              {student.enabled && !student.authenticated && !sample && (
                <a
                  className="button primary"
                  href={student.loginUrl + "?chat=true"}
                >
                  {l("เข้าสู่ระบบด้วยบัญชี KU", "Sign in with KU")}
                </a>
              )}
              {student.authenticated && (
                <button
                  onClick={async () => {
                    request.current?.abort();
                    try {
                      await student.signOut();
                    } catch {
                      setError(l("ออกจากระบบไม่สำเร็จ", "Sign out failed"));
                    }
                  }}
                >
                  {l("ออกจากบัญชี KU", "Sign out of KU")}
                </button>
              )}
              {error && <p role="alert">{error}</p>}
              {student.ready && (sample || student.authenticated || pilot) ? (
                <ConnectPlan
                  key={String(sample) + String(student.authenticated)}
                  sample={sample}
                  student={student.authenticated ? student : null}
                  controllerRef={request}
                  l={l}
                  cancel={leave}
                  onLoad={(data) => {
                    student.setPlan(data);
                    navigate("/", { replace: true });
                  }}
                />
              ) : (
                student.ready &&
                !student.enabled && (
                  <p>
                    {l(
                      "ขณะนี้ยังไม่มีสิทธิ์ทดลองดูเกรดที่ใช้งานได้ ลองแผนตัวอย่างหรือค้นหาวิชาแบบผู้เยี่ยมชมได้ครับ",
                      "No active pilot grade access. Try a sample plan or browse as a guest.",
                    )}
                  </p>
                )
              )}
              <div className="advisor-alternatives">
                <button
                  onClick={() => {
                    request.current?.abort();
                    setSample(!sample);
                  }}
                >
                  {sample
                    ? l("กลับไปหน้าเข้าสู่ระบบ", "Back to sign-in")
                    : l("ลองแผนการเรียนด้วยเกรดสมมติ", "Try fictional grades")}
                </button>
                <Link to="/">{t("Continue as guest")}</Link>
              </div>
              <details>
                <summary>
                  {l("ทดลองนำเข้าตารางเรียน", "Try a sample timetable")}
                </summary>
                <p>
                  {t(
                    "Use a fictional Bangkhen student to try importing a sample timetable.",
                  )}
                </p>
                <button
                  className="primary"
                  onClick={() => {
                    signInDemo();
                    navigate("/timetable");
                  }}
                >
                  {t("Sign in as demo student")}
                </button>
              </details>
            </>
          )}
        </div>
      </main>
    );
  return (
    <main id="main" className="account-page">
      <form className="account-card" onSubmit={submit}>
        <h1>{register ? t("Create account") : t("Sign in")}</h1>
        <p>{t("Save a timetable to your local account.")}</p>
        {field("username", "Username")}
        {register && field("email", "Email", "email")}
        {field("password", "Password (at least 10 characters)", "password")}
        {register && field("confirm", "Confirm password", "password")}
        {error && (
          <p className="error" role="alert">
            {t(error)}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy
            ? t("Please wait…")
            : register
              ? t("Create account")
              : t("Sign in")}
        </button>
        <Link to={register ? "/login" : "/register"}>
          {register
            ? t("Already registered? Sign in")
            : t("Create a new account")}
        </Link>
        <Link to="/">{t("Continue as guest")}</Link>
        <p className="hint">
          {t("Guest and account timetables are kept separately.")}
        </p>
      </form>
    </main>
  );
}
