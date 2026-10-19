import { FormEvent, useState } from "react";
import { api, ApiError } from "../../api/client";
import { login, Me } from "./session";

export function LoginPage({ onLogin }: { onLogin: (me: Me) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState("");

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
    <form onSubmit={submit} className="auth-box">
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
      <button type="button" className="text" onClick={(e) => {
        const name = String(new FormData(e.currentTarget.form!).get("login_name") || "").trim();

        if (!name) return setForgot("로그인명을 먼저 입력하세요.");
        // 응답은 계정 존재와 관계없이 같다. 관리자 사용자 화면에 ‘재설정 요청됨’으로 보인다.
        api.post("/auth/password-reset/request", { login_name: name }).finally(() =>
          setForgot("관리자에게 재설정을 요청했습니다. 관리자가 주는 링크로 새 암호를 정하세요."));
      }}>암호를 잊었어요</button>
      {forgot && <p role="status"><small>{forgot}</small></p>}
    </form>
  );
}
