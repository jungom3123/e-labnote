import { useEffect, useMemo, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { listProjects, Project } from "../projects/api";
import { issueResetLink, ResetLink, ResetLinkBox } from "../auth/ResetLinkBox";

type ScopeType = "SYSTEM" | "PROJECT" | "COLLECTION";

type Grant = { action: string; scope_type: ScopeType; scope_id: string | null; ownership: "ANY" | "SELF" };

type CatalogItem = { action: string; label: string; scope_types: ScopeType[]; ownership: boolean; self_only: boolean };

type RolePreset = { role: string; label: string; scope: ScopeType; grants: { action: string; ownership: "ANY" | "SELF" }[] };

type UserRow = { id: string; login_name: string; display_name: string; is_active: boolean };

type GrantState = { authz_epoch: number; grants: Grant[]; catalog: CatalogItem[]; roles: RolePreset[]; outside_scope_count: number };

type Preview = { added: Grant[]; removed: Grant[]; effective: Grant[] };

const SCOPE_LABEL: Record<ScopeType, string> = { SYSTEM: "시스템", PROJECT: "프로젝트", COLLECTION: "자료실" };

const errorText = (cause: unknown) =>
  cause instanceof ApiError ? [cause.message, ...Object.values(cause.fields)].join(" ") : String(cause);

const keyOf = (g: Grant) => `${g.action}|${g.scope_type}|${g.scope_id ?? ""}|${g.ownership}`;

export function PermissionsPage({ canIssueReset }: { canIssueReset: boolean }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [userId, setUserId] = useState("");
  const [state, setState] = useState<GrantState | null>(null);
  const [draft, setDraft] = useState<Grant[]>([]);
  const [scopeType, setScopeType] = useState<ScopeType>("SYSTEM");
  const [scopeId, setScopeId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saveKey, setSaveKey] = useState(newRequestKey);
  const [projects, setProjects] = useState<Project[]>([]);
  const [resetLink, setResetLink] = useState<ResetLink | null>(null);
  const [issuing, setIssuing] = useState(false);

  useEffect(() => {
    api.get<UserRow[]>("/users").then(setUsers, (e) => setError(e.message));
    listProjects().then(setProjects, () => setProjects([]));
  }, []);

  async function load(id: string) {
    setUserId(id);
    setPreview(null);
    setResetLink(null);
    setMessage("");
    setError("");

    if (!id) return setState(null);
    const s = await api.get<GrantState>(`/users/${id}/permission-grants`);
    setState(s);
    setDraft(s.grants);
  }

  const labelOf = useMemo(() => new Map(state?.catalog.map((c) => [c.action, c.label]) ?? []), [state]);
  const currentScopeId = scopeType === "SYSTEM" ? null : scopeId.trim().toLowerCase();
  const inScope = (g: Grant) => g.scope_type === scopeType && g.scope_id === currentScopeId;

  const describe = (g: Grant) =>
    `${labelOf.get(g.action) ?? g.action}${g.ownership === "SELF" ? " · 본인" : ""} (${SCOPE_LABEL[g.scope_type]}${g.scope_id ? ` ${g.scope_id}` : ""})`;

  function setGrant(action: string, ownership: "ANY" | "SELF" | null) {
    setPreview(null);
    setDraft((d) => {
      const rest = d.filter((g) => !(g.action === action && inScope(g)));

      return ownership ? [...rest, { action, scope_type: scopeType, scope_id: currentScopeId, ownership }] : rest;
    });
  }

  // 역할 묶음(A-31): 프로젝트에서는 노트·의견 권한을 Author/Approver 묶음으로 바꾸고(둘은 함께 가질 수 없음),
  // 시스템에서는 Manager 묶음의 관리 권한을 더한다.
  function applyRole(role: RolePreset) {
    setPreview(null);
    setDraft((d) => [
      ...d.filter((g) => !(inScope(g) && (role.scope === "PROJECT" ? /^(notes|comments)\./.test(g.action) : role.grants.some((r) => r.action === g.action)))),
      ...role.grants.map((r) => ({ action: r.action, scope_type: scopeType, scope_id: currentScopeId, ownership: r.ownership })),
    ]);
  }

  async function runPreview() {
    setError("");

    try {
      setPreview(await api.post<Preview>("/permissions/preview", { user_id: userId, grants: draft }));
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function save() {
    if (!state) return;
    setError("");

    try {
      await api.put(`/users/${userId}/permission-grants`, { grants: draft, expected_authz_epoch: state.authz_epoch, reason }, saveKey);
      setSaveKey(newRequestKey());
      await load(userId);
      setReason("");
      setMessage("저장했습니다.");
    } catch (e) {
      if (e instanceof ApiError && e.code === "STATE_CONFLICT") {
        setSaveKey(newRequestKey());
        await load(userId);
        setError("다른 관리자가 먼저 변경했습니다. 최신 내용을 다시 불러왔으니 확인 후 저장하세요.");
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

  const scopeReady = scopeType === "SYSTEM" || /^[0-9a-f-]{36}$/i.test(scopeId.trim());

  return (
    <main className="page">
      <h1>사용자·권한 설정하기</h1>
      <label>
        대상 사용자
        <select value={userId} onChange={(e) => load(e.target.value)} disabled={issuing} style={{ display: "block" }}>
          <option value="">선택</option>
          {users.map((u) => (
            <option key={u.id} value={u.id} disabled={!u.is_active}>
              {u.display_name} ({u.login_name}){u.is_active ? "" : " · 비활성"}
            </option>
          ))}
        </select>
      </label>

      {state && (
        <>
          {canIssueReset && users.find((u) => u.id === userId)?.is_active && (
            <section aria-label="암호 재설정 링크" className="panel quiet">
              <div><button type="button" onClick={issueLink} disabled={issuing}>재설정 링크 발급</button></div>
              {resetLink && <ResetLinkBox link={resetLink} />}
            </section>
          )}
          <div style={{ display: "flex", gap: 12 }}>
            <label>
              범위
              <select value={scopeType} onChange={(e) => /* SAFETY: 선택지는 SCOPE_LABEL의 ScopeType 키로만 만든다. */ setScopeType(e.target.value as ScopeType)} style={{ display: "block" }}>
                {/* SAFETY: SCOPE_LABEL은 Record<ScopeType, string>이라 키가 모두 ScopeType이다. */ (Object.keys(SCOPE_LABEL) as ScopeType[]).map((s) => (
                  <option key={s} value={s}>{SCOPE_LABEL[s]}</option>
                ))}
              </select>
            </label>
            {scopeType === "PROJECT" && (
              <label>
                프로젝트
                <select aria-label="프로젝트" value={scopeId} onChange={(e) => setScopeId(e.target.value)} style={{ display: "block" }}>
                  <option value="">선택</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
                </select>
              </label>
            )}
            {scopeType === "COLLECTION" && (
              <label>
                자료실 ID
                <input value={scopeId} onChange={(e) => setScopeId(e.target.value)} style={{ display: "block", width: 320 }} />
              </label>
            )}
          </div>
          {state.outside_scope_count > 0 && <p>관리 범위 밖 권한 {state.outside_scope_count}건은 표시·변경하지 않습니다.</p>}

          {scopeReady && (
            <fieldset>
              <legend>{SCOPE_LABEL[scopeType]} 권한</legend>
              {state.roles.some((r) => r.scope === scopeType) && (
                <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                  {state.roles.filter((r) => r.scope === scopeType).map((r) => (
                    <button key={r.role} type="button" onClick={() => applyRole(r)}>{r.label} 묶음 적용</button>
                  ))}
                </div>
              )}
              {state.catalog.filter((c) => c.scope_types.includes(scopeType)).map((c) => {
                const g = draft.find((x) => x.action === c.action && inScope(x));

                return (
                  <div key={c.action} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <label>
                      <input type="checkbox" checked={!!g} onChange={(e) => setGrant(c.action, e.target.checked ? (c.self_only ? "SELF" : "ANY") : null)} /> {c.label}
                      {c.self_only && " (본인만)"}
                    </label>
                    {c.ownership && !c.self_only && g && (
                      <select aria-label={`${c.label} 범위`} value={g.ownership} onChange={(e) => /* SAFETY: 선택지는 ANY·SELF 두 개뿐이다. */ setGrant(c.action, e.target.value as "ANY" | "SELF")}>
                        <option value="ANY">다른 사람 포함</option>
                        <option value="SELF">본인</option>
                      </select>
                    )}
                  </div>
                );
              })}
            </fieldset>
          )}

          <button onClick={runPreview}>적용 결과 미리보기</button>
          {preview && (
            <section aria-label="적용 결과" className="panel quiet">
              <strong>추가 {preview.added.length}건 · 제거 {preview.removed.length}건</strong>
              <ul>
                {preview.added.map((g) => <li key={keyOf(g)}>+ {describe(g)}</li>)}
                {preview.removed.map((g) => <li key={keyOf(g)}>- {describe(g)}</li>)}
              </ul>
            </section>
          )}
          <label>
            변경 사유
            <input value={reason} onChange={(e) => setReason(e.target.value)} style={{ display: "block", width: "100%" }} />
          </label>
          <button className="primary" onClick={save} disabled={!reason.trim()}>저장</button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
