import { FormEvent, useState } from "react";
import { api, ApiError } from "../../api/client";

const errorText = (cause: unknown) =>
  cause instanceof ApiError ? [cause.message, ...Object.values(cause.fields)].join(" ") : "서버에 연결할 수 없습니다.";

const RULE = "12자 이상, 흔한 암호·숫자만·로그인명과 비슷한 암호는 쓸 수 없습니다.";

function twoPasswords(d: FormData): string | null {
  const a = String(d.get("new_password"));

  return a === String(d.get("confirm")) ? a : null;
}

/** 관리자가 준 링크(#/setup?uid=…&token=…)로 처음 암호를 정하거나 재설정한다. 로그인 없이 연다. */
export function SetupPasswordPage({ query }: { query: string }) {
  const params = new URLSearchParams(query);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = twoPasswords(new FormData(e.currentTarget));

    if (!password) return setError("두 암호가 다릅니다.");
    setError("");

    try {
      await api.post("/auth/password-reset/complete", { uid: params.get("uid") ?? "", token: params.get("token") ?? "", new_password: password });
      history.replaceState(null, "", "/#/");  // 주소창·방문 기록에서 토큰을 지운다
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError && err.code === "INVALID_TOKEN"
        ? "링크가 만료됐거나 이미 사용됐습니다. 관리자에게 새 링크를 요청하세요." : errorText(err));
    }
  }

  if (done) {
    return (
      <main className="auth-box">
        <h1>암호를 정했습니다</h1>
        <p>이제 로그인하세요.</p>
        <a href="/#/" onClick={() => location.reload()}>로그인 화면으로</a>
      </main>
    );
  }

  return (
    <form onSubmit={submit} className="auth-box">
      <h1>암호 정하기</h1>
      <p><small>{RULE}</small></p>
      <label>새 암호 <input name="new_password" type="password" autoComplete="new-password" required minLength={12} className="wide" /></label>
      <label>새 암호 확인 <input name="confirm" type="password" autoComplete="new-password" required className="wide" /></label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary">암호 저장</button>
    </form>
  );
}

/** 로그인한 사용자의 본인 암호 변경. 다른 기기의 로그인은 끊긴다. */
export function AccountPage({ name, login }: { name: string; login: string }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    const password = twoPasswords(d);
    setMessage("");

    if (!password) return setError("두 새 암호가 다릅니다.");
    setError("");

    try {
      await api.post("/me/password", { current_password: String(d.get("current_password")), new_password: password });
      form.reset();
      setMessage("암호를 바꿨습니다. 다른 기기의 로그인은 끊겼습니다.");
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <main className="page narrow">
      <h1>내 계정</h1>
      <p>{name} · 로그인명 {login}</p>
      <form onSubmit={submit} className="panel" aria-label="암호 변경" style={{ maxWidth: 420 }}>
        <h2>암호 변경</h2>
        <small>{RULE}</small>
        <label>현재 암호 <input name="current_password" type="password" autoComplete="current-password" required className="wide" /></label>
        <label>새 암호 <input name="new_password" type="password" autoComplete="new-password" required minLength={12} className="wide" /></label>
        <label>새 암호 확인 <input name="confirm" type="password" autoComplete="new-password" required className="wide" /></label>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <button type="submit" className="primary">암호 바꾸기</button>
      </form>
    </main>
  );
}
