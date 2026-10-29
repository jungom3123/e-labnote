import { useEffect, useMemo, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { issueResetLink, ResetLink, ResetLinkBox } from "../auth/ResetLinkBox";
import { AccessTable } from "./AccessTable";
import { Access, AccessBody, Custom, errorText, getAccess, Grant, Preview, previewAccess, putAccess, RoleDef, ScopeAccess } from "./api";
import { RoleEditDialog } from "./RoleEditDialog";

type UserRow = { id: string; login_name: string; display_name: string; is_active: boolean };

const CONFLICT = "다른 관리자가 먼저 변경했습니다. 최신 내용을 다시 불러왔으니 확인 후 저장하세요.";

// PUT은 전체 교체라 받은 system·모든 프로젝트·모든 묶음을 그대로 담아 시작한다
const bodyOf = (a: Access): AccessBody => ({
  system: a.system,
  projects: a.projects.map(({ project_id, roles, custom }) => ({ project_id, roles, custom })),
  collections: a.collections.map(({ collection_id, custom }) => ({ collection_id, custom })),
});

const counts = (custom: Custom[]) =>
  `+${custom.filter((c) => c.effect === "ALLOW").length} −${custom.filter((c) => c.effect === "DENY").length}`;

/** SC-09 사용자·권한(설계 §7): 사용자 목록 · 역할 요약 · 범위별 권한 표 · Custom · 역할 편집. */
export function PermissionsPage({ canIssueReset }: { canIssueReset: boolean }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [userId, setUserId] = useState("");
  const [access, setAccess] = useState<Access | null>(null);
  const [draft, setDraft] = useState<AccessBody | null>(null);
  const [scopeId, setScopeId] = useState<string | null>(null); // null = 시스템
  const [collectionId, setCollectionId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saveKey, setSaveKey] = useState(newRequestKey);
  const [resetLink, setResetLink] = useState<ResetLink | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [canEditRoles, setCanEditRoles] = useState(false);
  const [editing, setEditing] = useState<RoleDef | null>(null);

  useEffect(() => {
    api.get<UserRow[]>("/users").then(setUsers, (e) => setError(errorText(e)));
    // 역할 편집은 시스템 범위 권한 지정 담당만(서버가 다시 검사한다)
    api.get<{ grants: Grant[] }>("/me/capabilities").then(
      (c) => setCanEditRoles(c.grants.some((g) => g.action === "permissions.manage" && g.scope_type === "SYSTEM")),
      () => setCanEditRoles(false),
    );
  }, []);

  async function load(id: string, keepScope = false) {
    setUserId(id);
    setPreview(null);
    setResetLink(null);
    setMessage("");
    setError("");

    if (!keepScope) {
      setScopeId(null);
      setCollectionId("");
    }

    try {
      const a = await getAccess(id);

      setAccess(a);
      setDraft(bodyOf(a));
    } catch (e) {
      setAccess(null);
      setDraft(null);
      setError(errorText(e));
    }
  }

  const effective = useMemo(() => new Set(access?.effective.map((g) => `${g.action}|${g.scope_type}|${g.scope_id ?? ""}`)), [access]);

  function update(change: (d: AccessBody) => AccessBody) {
    setPreview(null);
    setMessage("");
    setDraft((d) => d && change(d));
  }

  const editScope = (sid: string | null, change: (s: ScopeAccess) => ScopeAccess) =>
    update((d) => (sid ? { ...d, projects: d.projects.map((p) => (p.project_id === sid ? { ...p, ...change(p) } : p)) } : { ...d, system: change(d.system) }));

  const setCustom = (action: string, next: Custom | null) =>
    editScope(scopeId, (s) => ({ ...s, custom: [...s.custom.filter((c) => c.action !== action), ...(next ? [next] : [])] }));

  const setCollection = (action: string, on: boolean) =>
    update((d) => ({
      ...d,
      collections: d.collections.map((c) => (c.collection_id === collectionId
        ? { ...c, custom: [...c.custom.filter((x) => x.action !== action), ...(on ? [{ action, ownership: "ANY" as const, effect: "ALLOW" as const }] : [])] }
        : c)),
    }));

  const scopeName = (g: Grant) =>
    g.scope_type === "SYSTEM" ? "시스템"
      : g.scope_type === "PROJECT" ? access?.projects.find((p) => p.project_id === g.scope_id)?.code ?? g.scope_id
        : access?.collections.find((c) => c.collection_id === g.scope_id)?.name ?? g.scope_id;

  const describe = (g: Grant) =>
    `${access?.catalog.find((c) => c.action === g.action)?.label ?? g.action}${g.ownership === "SELF" ? " · 본인" : ""} (${scopeName(g)})`;

  async function runPreview() {
    if (!draft) return;
    setError("");

    try {
      setPreview(await previewAccess(userId, draft));
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function save() {
    if (!access || !draft) return;
    setError("");
    setMessage("");

    try {
      await putAccess(userId, { ...draft, expected_authz_epoch: access.authz_epoch, reason }, saveKey);
      setSaveKey(newRequestKey());
      await load(userId, true);
      setReason("");
      setMessage("저장했습니다.");
    } catch (e) {
      // 서버가 답한 실패는 다음 시도에 새 요청키를 쓴다. 응답을 못 받았으면 같은 키로 다시 보낸다
      if (e instanceof ApiError) setSaveKey(newRequestKey());

      if (e instanceof ApiError && e.code === "STATE_CONFLICT") {
        await load(userId, true);
        setError(CONFLICT);
      } else setError(errorText(e));
    }
  }

  async function issueLink() {
    setError("");
    // 발급 중에는 버튼과 대상 선택을 잠가 중복 발급·다른 사용자 화면에 링크가 뜨는 일을 막는다
    setIssuing(true);

    try {
      setResetLink(await issueResetLink(userId));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setIssuing(false);
    }
  }

  const user = users.find((u) => u.id === userId);
  const scope = draft && (scopeId ? draft.projects.find((p) => p.project_id === scopeId) : draft.system);
  const systemRoles = access?.roles.filter((r) => r.scope_type === "SYSTEM") ?? [];
  const projectRoles = access?.roles.filter((r) => r.scope_type === "PROJECT") ?? [];
  const collection = draft?.collections.find((c) => c.collection_id === collectionId);

  return (
    <main className="page">
      <h1>사용자·권한 설정하기</h1>
      <div className="access-layout">
        <nav aria-label="사용자">
          <ul>
            {users.map((u) => (
              <li key={u.id}>
                <button type="button" aria-current={u.id === userId} disabled={issuing || !u.is_active} onClick={() => load(u.id)}>
                  {u.display_name} ({u.login_name}){u.is_active ? "" : " · 비활성"}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {user && access && draft && scope && (
          <section aria-label="권한 설정" className="access-detail">
            <h2>{user.display_name} ({user.login_name})</h2>
            {canIssueReset && user.is_active && (
              <section aria-label="암호 재설정 링크" className="panel quiet">
                <div><button type="button" onClick={issueLink} disabled={issuing}>재설정 링크 발급</button></div>
                {resetLink && <ResetLinkBox link={resetLink} />}
              </section>
            )}

            <table aria-label="역할 요약" className="access-table">
              <thead>
                <tr><th scope="col">범위</th><th scope="col">역할</th><th scope="col">Custom</th></tr>
              </thead>
              <tbody>
                <tr aria-selected={scopeId === null} onClick={() => setScopeId(null)}>
                  <th scope="row"><button type="button" className="text">시스템</button></th>
                  <td>
                    {systemRoles.map((r) => (
                      <label key={r.name} className="role-check">
                        <input
                          type="checkbox" aria-label={`${r.label} 역할`} checked={draft.system.roles.includes(r.name)}
                          onChange={(e) => editScope(null, (s) => ({ ...s, roles: e.target.checked ? [...s.roles, r.name] : s.roles.filter((x) => x !== r.name) }))}
                        /> {r.label}
                      </label>
                    ))}
                  </td>
                  <td>{counts(draft.system.custom)}</td>
                </tr>
                {draft.projects.map((p) => {
                  const info = access.projects.find((x) => x.project_id === p.project_id);

                  return (
                    <tr key={p.project_id} aria-selected={scopeId === p.project_id} onClick={() => setScopeId(p.project_id)}>
                      <th scope="row"><button type="button" className="text">{info?.code}</button> <small>{info?.name}</small></th>
                      <td>
                        {/* Author·Approver 겸임은 서버가 거부하므로 한 프로젝트에 역할 하나만 고른다 */}
                        <select aria-label={`${info?.code} 역할`} value={p.roles[0] ?? ""} onChange={(e) => editScope(p.project_id, (s) => ({ ...s, roles: e.target.value ? [e.target.value] : [] }))}>
                          <option value="">없음</option>
                          {projectRoles.map((r) => <option key={r.name} value={r.name}>{r.label}</option>)}
                        </select>
                      </td>
                      <td>{counts(p.custom)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {access.outside_scope_count > 0 && <p>관리 범위 밖 권한 {access.outside_scope_count}건은 표시·변경하지 않습니다.</p>}

            <AccessTable
              scopeType={scopeId ? "PROJECT" : "SYSTEM"} scopeId={scopeId}
              title={scopeId ? access.projects.find((x) => x.project_id === scopeId)?.code ?? "" : "시스템"}
              catalog={access.catalog} effective={effective} custom={scope.custom} roles={access.roles} assigned={scope.roles}
              onCustom={setCustom} canEditRoles={canEditRoles} onEditRole={setEditing}
            />

            <div className="access-save">
              <label>
                변경 사유
                <input value={reason} onChange={(e) => setReason(e.target.value)} style={{ display: "block", width: "100%" }} />
              </label>
              <button type="button" onClick={runPreview}>미리보기</button>
            </div>
            {preview && (
              <section aria-label="적용 결과" className="panel quiet">
                <strong>추가 {preview.added.length}건 · 제거 {preview.removed.length}건</strong>
                <ul>
                  {preview.added.map((g) => <li key={`+${g.action}|${g.scope_type}|${g.scope_id}|${g.ownership}`}>+ {describe(g)}</li>)}
                  {preview.removed.map((g) => <li key={`-${g.action}|${g.scope_type}|${g.scope_id}|${g.ownership}`}>- {describe(g)}</li>)}
                </ul>
              </section>
            )}
            <div><button type="button" className="primary" onClick={save} disabled={!reason.trim()}>저장</button></div>

            <details>
              <summary>자료 묶음 권한</summary>
              <label>
                자료 묶음
                <select aria-label="자료 묶음" value={collectionId} onChange={(e) => setCollectionId(e.target.value)} style={{ display: "block" }}>
                  <option value="">선택</option>
                  {access.collections.map((c) => <option key={c.collection_id} value={c.collection_id}>{c.name}</option>)}
                </select>
              </label>
              {collection && access.catalog.filter((c) => c.scope_types.includes("COLLECTION")).map((c) => (
                <label key={c.action} className="role-check">
                  <input
                    type="checkbox" aria-label={c.label}
                    checked={collection.custom.some((x) => x.action === c.action && x.effect === "ALLOW")}
                    onChange={(e) => setCollection(c.action, e.target.checked)}
                  /> {c.label}
                </label>
              ))}
            </details>
          </section>
        )}
      </div>
      {editing && access && (
        <RoleEditDialog
          role={editing} catalog={access.catalog} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(userId, true); }}
        />
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
