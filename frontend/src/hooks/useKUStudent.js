import { useEffect, useState } from "react";
import { api } from "../services/courseApi";
import { privateRegistration } from "../utils/registeredTimetable";

export function useKUStudent(enabled) {
  const [session, setSession] = useState(null);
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

  useEffect(() => {
    if (!session?.authenticated) return;
    const expires = setTimeout(
      expire,
      Math.max(0, session.expires_at * 1000 - Date.now()),
    );
    return () => clearTimeout(expires);
  }, [session]);

  function expire() {
    setSession({ authenticated: false });
    setRegistration(null);
  }

  async function signOut() {
    await api.post("/ku-student/logout");
    expire();
  }

  function showRegistration(record) {
    setRegistration(privateRegistration(record));
  }

  return {
    enabled,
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
