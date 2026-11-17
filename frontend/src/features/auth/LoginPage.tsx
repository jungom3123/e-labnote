import { FormEvent, useState } from "react";
import { api, ApiError } from "../../api/client";
import { login, Me } from "./session";
import { LoadingButton } from "../feedback/LoadingButton";

const box = { display: "grid", gap: 8, maxWidth: 320, margin: "15vh auto", padding: "0 16px" } as const;

export function LoginPage({ onLogin }: { onLogin: (me: Me) => void }) {
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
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

  // 계정이 있든 없든 같은 안내만 보인다. 속도 제한(429)과 연결 실패만 따로 알린다.
  async function requestReset(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    setSent(false);

    try {
      await api.post("/auth/password-reset/request", { login_name: String(form.get("login_name")) });
      setSent(true);
    } catch (err) {
      if (!(err instanceof ApiError)) setError("서버에 연결할 수 없습니다.");
      else if (err.status === 429) setError(err.message);
      else setSent(true);
    } finally {
      setBusy(false);
    }
  }

  function switchView(next: boolean) {
    setResetting(next);
    setError("");
    setSent(false);
  }

  if (resetting) {
    return (
      <form onSubmit={requestReset} style={box}>
        <h1>암호 재설정 요청</h1>
        <label>
          로그인명
          <input name="login_name" autoComplete="username" required style={{ display: "block", width: "100%" }} />
        </label>
        {sent && <p role="status">요청을 보냈습니다. 관리자가 재설정 링크를 전달할 때까지 기다리세요.</p>}
        {error && <p role="alert">{error}</p>}
        <LoadingButton type="submit" className="primary" busy={busy}>재설정 요청</LoadingButton>
        <button type="button" onClick={() => switchView(false)}>로그인으로 돌아가기</button>
      </form>
    );
  }

  return (
    <form onSubmit={submit} style={box}>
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
      <LoadingButton type="submit" className="primary" busy={busy}>로그인</LoadingButton>
      <button type="button" className="text" onClick={() => switchView(true)}>암호를 잊었어요</button>
    </form>
  );
}
