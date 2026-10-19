import { FormEvent, useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";

type UserRow = { id: string; login_name: string; display_name: string; is_active: boolean; password_set: boolean; reset_requested_at: string | null };

type Link = { uid: string; token: string };

const errorText = (cause: unknown) =>
  cause instanceof ApiError ? [cause.message, ...Object.values(cause.fields)].join(" ") : String(cause);

/** 암호 설정 링크. 서버는 링크를 저장·기록하지 않으므로 관리자가 직접 전달한다(O-09). */
export const setupUrl = (link: Link) => `${location.origin}/#/setup?uid=${encodeURIComponent(link.uid)}&token=${encodeURIComponent(link.token)}`;

export function UsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [issued, setIssued] = useState<{ name: string; url: string } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const reload = () => api.get<UserRow[]>("/users").then(setUsers, (e) => setError(errorText(e)));

  useEffect(() => {
    reload();
  }, []);

  async function run(fn: () => Promise<void>) {
    setError("");
    setCopied(false);

    try {
      await fn();
      await reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    const display = String(d.get("display_name"));

    run(async () => {
      const res = await api.post<{ setup: Link | null }>("/users", { login_name: String(d.get("login_name")), display_name: display }, newRequestKey());

      if (res.setup) setIssued({ name: display, url: setupUrl(res.setup) });
      form.reset();
    });
  }

  const issueLink = (u: UserRow) =>
    run(async () => setIssued({ name: u.display_name, url: setupUrl(await api.post<Link>(`/users/${u.id}/password-link`, {}, newRequestKey())) }));

  function deactivate(u: UserRow) {
    const reason = prompt(`${u.display_name}(${u.login_name}) 계정을 비활성화합니다. 사유를 입력하세요.\n과거 작성·서명 기록은 그대로 남습니다.`);

    if (reason?.trim()) run(() => api.post(`/users/${u.id}/deactivate`, { reason }, newRequestKey()));
  }

  async function copy(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(true);
  }

  return (
    <main className="page narrow">
      <h1>사용자</h1>
      <form onSubmit={create} className="panel" aria-label="새 사용자">
        <h2>새 사용자</h2>
        <div className="row">
          <label>로그인명 <input name="login_name" required maxLength={150} autoComplete="off" /></label>
          <label>표시 이름 <input name="display_name" required maxLength={100} /></label>
          <button type="submit" className="primary">계정 만들기</button>
        </div>
        <small>계정을 만들면 암호 설정 링크가 한 번 나옵니다. 본인에게 직접 전달하세요. 권한은 ‘권한 관리’에서 Author/Approver 묶음으로 줍니다.</small>
      </form>

      {issued && (
        <section className="dialog" aria-label="암호 설정 링크">
          <h2>{issued.name}님의 암호 설정 링크</h2>
          <p className="notice warn">이 링크를 아는 사람은 이 계정의 암호를 정할 수 있습니다. 메신저 단체방·공용 게시판에 올리지 말고 본인에게만 전달하세요. 암호를 정하면 링크는 더 쓸 수 없습니다.</p>
          <input readOnly value={issued.url} aria-label="링크" className="wide" onFocus={(e) => e.currentTarget.select()} />
          <div className="row">
            <button className="primary" onClick={() => copy(issued.url)}>링크 복사</button>
            <button onClick={() => setIssued(null)}>닫기</button>
            {copied && <span role="status">복사했습니다.</span>}
          </div>
        </section>
      )}

      {error && <p role="alert" className="notice danger">{error}</p>}

      <table aria-label="사용자 목록">
        <thead>
          <tr><th>로그인명</th><th>표시 이름</th><th>상태</th><th>작업</th></tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.login_name}</td>
              <td>{u.display_name}</td>
              <td>
                {!u.is_active ? <span className="badge">비활성</span>
                  : !u.password_set ? <span className="badge warn">암호 설정 대기</span>
                    : <span className="badge ok">사용 중</span>}
                {u.is_active && u.reset_requested_at && (
                  <span className="badge info" title={new Date(u.reset_requested_at).toLocaleString()}> 재설정 요청됨</span>
                )}
              </td>
              <td>
                {u.is_active && (
                  <div className="row">
                    <button className="small" onClick={() => issueLink(u)}>{u.password_set ? "재설정 링크" : "설정 링크 다시 발급"}</button>
                    <button className="small danger" onClick={() => deactivate(u)}>비활성화</button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
