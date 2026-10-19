import { FormEvent, useState } from "react";
import { ApiError } from "../../api/client";
import { login, Me } from "./session";

export function LoginPage({ onLogin }: { onLogin: (me: Me) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");

    try {
      onLogin(await login(String(form.get("login_name")), String(form.get("password")), form.get("review_only") === "on"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "서버에 연결할 수 없습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 8, maxWidth: 320, margin: "15vh auto", padding: "0 16px" }}>
      <h1>케미존 전자연구노트</h1>
      <label>
        로그인명
        <input name="login_name" autoComplete="username" required style={{ display: "block", width: "100%" }} />
      </label>
      <label>
        암호
        <input name="password" type="password" autoComplete="current-password" required style={{ display: "block", width: "100%" }} />
      </label>
      <label><input type="checkbox" name="review_only" /> 검토 전용으로 로그인(모바일·공용 기기)</label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>로그인</button>
    </form>
  );
}
