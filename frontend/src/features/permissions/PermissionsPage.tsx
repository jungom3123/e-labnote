import { useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { issueResetLink, ResetLink, ResetLinkBox } from "../auth/ResetLinkBox";

type UserRow = {
  id: string; login_name: string; display_name: string; is_active: boolean; authz_epoch: number;
  manager: boolean; approver: boolean; author_project_ids: string[];
};

type ProjectRow = { id: string; code: string; name: string; status: string };

type RolesView = { policy_version: string; users: UserRow[]; projects: ProjectRow[] };

const errorText = (cause: unknown) =>
  cause instanceof ApiError ? [cause.message, ...Object.values(cause.fields)].join(" ") : String(cause);

/** 역할 화면(T35): Manager·Approver는 시스템 전체, Author는 프로젝트별로 켠다. 권한은 서버가 매 요청 검사한다. */
export function PermissionsPage() {
  const [view, setView] = useState<RolesView | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [resetLink, setResetLink] = useState<{ userId: string; link: ResetLink } | null>(null);
  const [issuing, setIssuing] = useState(false);

  const load = () => api.get<RolesView>("/roles").then(setView, (e) => setError(errorText(e)));

  useEffect(() => { load(); }, []);

  async function issueLink(userId: string) {
    setError("");
    // 발급 중에는 버튼을 잠가 중복 발급·다른 사용자 행에 링크가 뜨는 일을 막는다
    setIssuing(true);
    setResetLink(null);

    try {
      setResetLink({ userId, link: await issueResetLink(userId) });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setIssuing(false);
    }
  }

  return (
    <main className="page">
      <h1>사용자·권한 설정하기</h1>
      <p><small>Manager는 사용자·권한·서버 관리, Approver는 모든 프로젝트의 검토·승인, Author는 지정한 프로젝트의 노트 작성을 맡습니다. 열람은 로그인한 모두에게 열려 있습니다.</small></p>
      {view?.users.map((u) => (
        <UserRoles key={`${u.id}:${u.authz_epoch}`} user={u} projects={view.projects} issuing={issuing}
          onIssue={() => issueLink(u.id)} link={resetLink?.userId === u.id ? resetLink.link : null}
          onSaved={async () => { setError(""); await load(); setMessage("저장했습니다."); }}
          onConflict={async (text) => { setMessage(""); await load(); setError(text); }} />
      ))}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

function UserRoles({ user, projects, issuing, onIssue, link, onSaved, onConflict }: {
  user: UserRow; projects: ProjectRow[]; issuing: boolean; onIssue: () => void; link: ResetLink | null;
  onSaved: () => Promise<void>; onConflict: (text: string) => Promise<void>;
}) {
  const [manager, setManager] = useState(user.manager);
  const [approver, setApprover] = useState(user.approver);
  const [authors, setAuthors] = useState(() => new Set(user.author_project_ids));
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const name = user.display_name;
  const off = !user.is_active;

  function toggle(id: string, on: boolean) {
    setAuthors((s) => {
      const next = new Set(s);

      if (on) next.add(id);
      else next.delete(id);

      return next;
    });
  }

  async function save() {
    try {
      await api.put(`/users/${user.id}/roles`,
        { manager, approver, author_project_ids: [...authors].sort(), expected_authz_epoch: user.authz_epoch, reason }, key);
      await onSaved();
    } catch (e) {
      setKey(newRequestKey());

      // 마지막 Manager 보호 등 서버 문구는 그대로, epoch 충돌은 다시 읽은 뒤 안내한다
      const epochConflict = e instanceof ApiError && e.code === "STATE_CONFLICT" && !e.message.includes("Manager");

      await onConflict(epochConflict ? "다른 관리자가 먼저 변경했습니다. 최신 내용을 다시 불러왔으니 확인 후 저장하세요." : errorText(e));
    }
  }

  return (
    <section aria-label={`${name} 역할`} className="panel quiet">
      <strong>{name} ({user.login_name}){off ? " · 비활성" : ""}</strong>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <label><input type="checkbox" aria-label={`${name} Manager`} checked={manager} disabled={off} onChange={(e) => setManager(e.target.checked)} /> Manager</label>
        <label><input type="checkbox" aria-label={`${name} Approver`} checked={approver} disabled={off} onChange={(e) => setApprover(e.target.checked)} /> Approver</label>
      </div>
      <details>
        <summary>Author 프로젝트 ({authors.size})</summary>
        {projects.map((p) => (
          <div key={p.id}>
            <label>
              <input type="checkbox" aria-label={`${name} Author ${p.code}`} checked={authors.has(p.id)} disabled={off} onChange={(e) => toggle(p.id, e.target.checked)} /> {p.code} · {p.name}
            </label>
          </div>
        ))}
      </details>
      {!off && (
        <>
          <label>
            변경 사유 <input aria-label={`${name} 변경 사유`} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="primary" aria-label={`${name} 저장`} onClick={save} disabled={!reason.trim()}>저장</button>
            <button type="button" aria-label={`${name} 재설정 링크 발급`} onClick={onIssue} disabled={issuing}>재설정 링크 발급</button>
          </div>
        </>
      )}
      {link && <ResetLinkBox link={link} />}
    </section>
  );
}
