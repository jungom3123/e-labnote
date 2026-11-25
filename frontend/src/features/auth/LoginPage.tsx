import { FormEvent, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "../../api/client";
import { login, Me } from "./session";
import { LoadingButton } from "../feedback/LoadingButton";

/** 로그인·암호 재설정 공통 틀(A-200): 왼쪽 소개 칸 + 오른쪽 폼. 휴대폰에서는 소개가 위로 접힌다 */
function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="auth-split">
      <section className="auth-intro" aria-labelledby="auth-app">
        <p id="auth-app" className="auth-app">케미존 전자연구노트</p>
        <p>실험·배합·결과를 기록하고 검토 받는 연구실 노트예요.</p>
      </section>
      {children}
    </main>
  );
}

export function LoginPage({ onLogin }: { onLogin: (me: Me) => void }) {
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false); // 실패하면 켜고, 흔들림이 끝나면 끈다(A-215)
  const password = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");

    try {
      onLogin(await login(String(form.get("login_name")), String(form.get("password"))));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "서버에 연결할 수 없어요.");
      setShake(true);
      password.current?.focus(); // 바로 다시 입력하게 암호 칸으로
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
      if (!(err instanceof ApiError)) setError("서버에 연결할 수 없어요.");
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
      <AuthFrame>
      <form onSubmit={requestReset} className="auth-box">
        <h1>암호 재설정 요청</h1>
        <label>
          로그인 아이디
          <input name="login_name" autoComplete="username" required className="wide" />
        </label>
        {sent && <p role="status">요청을 보냈어요. 관리자가 재설정 링크를 전달할 때까지 기다리세요.</p>}
        {error && <p role="alert">{error}</p>}
        <LoadingButton type="submit" className="primary" busy={busy}>재설정 요청</LoadingButton>
        <button type="button" onClick={() => switchView(false)}>로그인으로 돌아가기</button>
      </form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
    <form onSubmit={submit} className={shake ? "auth-box shake" : "auth-box"} onAnimationEnd={() => setShake(false)}>
      <h1>로그인</h1>
      <label>
        로그인 아이디
        <input name="login_name" autoComplete="username" required className="wide" />
      </label>
      <label>
        암호
        <input ref={password} name="password" type="password" autoComplete="current-password" required className="wide" />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="auth-actions">
        <LoadingButton type="submit" className="primary" busy={busy}>로그인</LoadingButton>
        <button type="button" className="text" onClick={() => switchView(true)}>암호를 잊었어요</button>
      </div>
    </form>
    </AuthFrame>
  );
}
