import { useEffect, useRef, useState } from "react";
import { ApiError, newRequestKey } from "../../api/client";
import { CatalogItem, errorText, GROUPS, Ownership, putRole, RoleDef } from "./api";

type Props = { role: RoleDef; catalog: CatalogItem[]; onClose: () => void; onSaved: () => void; onConflict: () => void };

/** 역할 정의 편집(시스템 Manager만, 설계 §7). 저장하면 그 역할을 가진 모든 사람에게 즉시 반영된다. */
export function RoleEditDialog({ role, catalog, onClose, onSaved, onConflict }: Props) {
  const [grants, setGrants] = useState(role.grants);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newRequestKey);
  const first = useRef<HTMLHeadingElement>(null);

  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = (action: string, ownership: Ownership | null) =>
    setGrants((g) => [...g.filter((x) => x.action !== action), ...(ownership ? [{ action, ownership }] : [])]);

  async function save() {
    setError("");
    setBusy(true);

    try {
      await putRole(role.name, { grants, expected_version: role.version, reason }, key);
      onSaved();
    } catch (e) {
      // 다른 관리자가 먼저 바꿨으면 창을 닫고 최신 역할 버전을 다시 읽는다(다시 열면 새 버전으로 시작)
      if (e instanceof ApiError && e.code === "STATE_CONFLICT") return onConflict();

      // 서버가 답한 실패는 다음 시도에 새 요청키를 쓴다. 응답을 못 받았으면 같은 키로 다시 보낸다
      if (e instanceof ApiError) setKey(newRequestKey());
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-label={`${role.label} 역할 편집`} aria-modal="true" className="dialog settings-dialog">
      <h2 ref={first} tabIndex={-1}>{role.label} 역할 편집</h2>
      {GROUPS.map((group) => {
        const items = catalog.filter((c) => c.group === group && c.scope_types.includes(role.scope_type));

        if (!items.length) return null;

        return (
          <fieldset key={group}>
            <legend>{group}</legend>
            {items.map((c) => {
              const g = grants.find((x) => x.action === c.action);

              return (
                <div key={c.action} className="role-edit-row">
                  <label>
                    <input
                      type="checkbox" aria-label={c.label} checked={!!g}
                      onChange={(e) => set(c.action, e.target.checked ? (c.self_only ? "SELF" : "ANY") : null)}
                    /> {c.label}
                  </label>
                  {c.ownership && !c.self_only && g && (
                    <select aria-label={`${c.label} 범위`} value={g.ownership} onChange={(e) => /* SAFETY: 선택지는 ANY·SELF 두 개뿐이다. */ set(c.action, e.target.value as Ownership)}>
                      <option value="ANY">다른 사람 포함</option>
                      <option value="SELF">본인</option>
                    </select>
                  )}
                </div>
              );
            })}
          </fieldset>
        );
      })}
      <label>
        변경 사유
        <input value={reason} onChange={(e) => setReason(e.target.value)} style={{ display: "block", width: "100%" }} />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="settings-actions">
        <button type="button" className="primary" onClick={save} disabled={busy || !reason.trim()}>저장</button>
        <button type="button" onClick={onClose}>취소</button>
      </div>
    </div>
  );
}
