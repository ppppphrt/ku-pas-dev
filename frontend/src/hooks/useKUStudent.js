import { useCallback, useEffect, useState } from "react";
import { api } from "../services/courseApi";
import { privateRegistration } from "../utils/registeredTimetable";

export function useKUStudent(enabled) {
  const [session, setSession] = useState(null);
  const [plan, setPlan] = useState(null);
  const [revision, setRevision] = useState(0);
  const clearPlan = useCallback(() => {
    setPlan(null);
    setRevision((value) => value + 1);
  }, []);
  useEffect(() => {
    if (!plan) return;
    const timer = setTimeout(clearPlan, 15 * 60 * 1000);
    window.addEventListener("pagehide", clearPlan);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", clearPlan);
    };
  }, [plan, clearPlan]);
  const [registration, setRegistration] = useState(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    api
      .get("/ku-student/session", { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setSession(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSession({ authenticated: false });
      });
    return () => controller.abort();
  }, [enabled]);

  const expire = useCallback(() => {
    clearPlan();
    setSession({ authenticated: false });
    setRegistration(null);
  }, [clearPlan]);
  useEffect(() => {
    if (!session?.authenticated) return;
    const expires = setTimeout(
      expire,
      Math.max(0, session.expires_at * 1000 - Date.now()),
    );
    return () => clearTimeout(expires);
  }, [session, expire]);

  async function signOut() {
    await api.post("/ku-student/logout");
    expire();
  }

  function showRegistration(record) {
    setRegistration(privateRegistration(record));
  }

  return {
    enabled,
    plan,
    setPlan,
    clearPlan,
    revision,
    ready: !enabled || Boolean(session),
    authenticated: Boolean(enabled && session?.authenticated),
    registration,
    loginUrl: api.getUri({ url: "/ku-student/login" }),
    showRegistration,
    hideRegistration: () => setRegistration(null),
    expire,
    signOut,
  };
}
