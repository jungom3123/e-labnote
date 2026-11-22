import { FormEvent, useState } from "react";
import { api, ApiError } from "../../api/client";
import { LoadingButton } from "../feedback/LoadingButton";

/** 토큰은 URL 해시(#/reset-password?uid=…&token=…)에만 있어 서버 로그·Referer로 새지 않는다. 처음 한 번만 읽는다. */
function readLink() {
  const q = new URLSearchParams(location.hash.split("?")[1] ?? "");

  return { uid: q.get("uid") ?? "", token: q.get("token") ?? "" };
}

export function ResetPasswordPage() {
  const [link] = useState(readLink);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = String(form.get("new_password"));
    setError("");

    if (password !== String(form.get("confirm"))) return setError("새 암호와 확인 값이 달라요.");
    setBusy(true);

    try {
      await api.post("/auth/password-reset/complete", { uid: link.uid, token: link.token, new_password: password });
      history.replaceState(null, "", "/");
      setDone(true);
    } catch (err) {
      if (!(err instanceof ApiError)) setError("서버에 연결할 수 없어요.");
      else if (err.code === "INVALID_TOKEN") setError(`${err.message} 관리자에게 새 링크를 요청하세요.`);
      else setError([err.message, ...Object.values(err.fields)].join(" "));
    } finally {
      setBusy(false);
    }
  }

  if (!link.uid || !link.token) return <main className="auth-box"><h1>새 암호 설정</h1><p role="alert">링크가 올바르지 않아요.</p></main>;

  if (done) {
    return (
      <main className="auth-box">
        <h1>새 암호 설정</h1>
        <p role="status">암호를 설정했어요. 새 암호로 로그인하세요.</p>
        <a href="/" onClick={(e) => { e.preventDefault(); location.reload(); }}>로그인</a>
      </main>
    );
  }

  return (
    <main>
    <form onSubmit={submit} className="auth-box">
      <h1>새 암호 설정</h1>
      <label>
        새 암호
        <input name="new_password" type="password" autoComplete="new-password" required className="wide" />
      </label>
      <label>
        새 암호 확인
        <input name="confirm" type="password" autoComplete="new-password" required className="wide" />
      </label>
      {error && <p role="alert">{error}</p>}
      <LoadingButton type="submit" className="primary" busy={busy}>암호 설정</LoadingButton>
    </form>
    </main>
  );
}
