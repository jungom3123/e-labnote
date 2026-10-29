import { CatalogItem, Custom, GROUPS, Ownership, RoleDef, ScopeType } from "./api";

type Props = {
  scopeType: ScopeType;
  scopeId: string | null;
  title: string;
  catalog: CatalogItem[];
  effective: Set<string>; // `${action}|${scope_type}|${scope_id ?? ""}`
  custom: Custom[];
  roles: RoleDef[];
  assigned: string[];
  onCustom: (action: string, next: Custom | null) => void;
  canEditRoles: boolean;
  onEditRole: (role: RoleDef) => void;
  readOnly?: boolean; // 시스템 범위를 시스템 Manager가 아닌 담당이 볼 때(저장하면 서버가 403)
};

const TRI = { NONE: "없음", ALLOW: "더함", DENY: "뺌" };

/** 3상태 순환: 없음 → 더함(ALLOW) → 뺌(DENY) → 없음. 뺌은 ANY라 같은 범위의 본인 권한도 뺀다. */
function nextCustom(c: CatalogItem, cur: Custom | undefined): Custom | null {
  const ownership: Ownership = c.self_only ? "SELF" : "ANY";

  if (!cur) return { action: c.action, ownership, effect: "ALLOW" };

  return cur.effect === "ALLOW" ? { action: c.action, ownership, effect: "DENY" } : null;
}

/** 한 범위의 권한 표(설계 §7): 요약(서버 실제 권한) · Custom · 이 범위에 지정 가능한 역할 열. */
export function AccessTable(p: Props) {
  const roles = p.roles.filter((r) => r.scope_type === p.scopeType);
  // 서버(_covers)처럼 시스템 범위로 가진 권한은 그 아래 범위도 덮는다
  const allowed = (action: string) => p.effective.has(`${action}|${p.scopeType}|${p.scopeId ?? ""}`) || p.effective.has(`${action}|SYSTEM|`);

  return (
    <table aria-label={`${p.title} 권한`} className="access-table">
      <thead>
        <tr>
          <th scope="col">권한</th>
          <th scope="col">요약</th>
          <th scope="col">Custom</th>
          {roles.map((r) => (
            <th scope="col" key={r.name}>
              {r.label}
              {p.canEditRoles && (
                <button type="button" className="small" aria-label={`${r.label} 역할 편집`} onClick={() => p.onEditRole(r)}>편집</button>
              )}
            </th>
          ))}
        </tr>
      </thead>
      {GROUPS.map((group) => {
        const items = p.catalog.filter((c) => c.group === group && c.scope_types.includes(p.scopeType));

        if (!items.length) return null;

        return (
          <tbody key={group}>
            <tr><th scope="rowgroup" colSpan={3 + roles.length}>{group}</th></tr>
            {items.map((c) => {
              const cur = p.custom.find((x) => x.action === c.action);
              const lines = roles.map((r) => r.grants.find((g) => g.action === c.action));
              // 중복: 지정된 역할이 같은 소유 범위로 이미 준 권한을 Custom으로 또 더함
              const dup = cur?.effect === "ALLOW" && roles.some((r, i) => lines[i]?.ownership === cur.ownership && p.assigned.includes(r.name));
              const on = allowed(c.action);

              return (
                <tr key={c.action}>
                  <th scope="row">{c.label}<small>{c.description}</small></th>
                  <td aria-label={`${c.label} 요약: ${on ? "허용" : "없음"}`}>{on ? "✓" : ""}</td>
                  <td>
                    <span className="tri-cell">
                      <button type="button" className="tri" aria-label={`${c.label} Custom: ${TRI[cur?.effect ?? "NONE"]}`} disabled={p.readOnly} onClick={() => p.onCustom(c.action, nextCustom(c, cur))}>
                        {cur?.effect === "ALLOW" ? "✓" : cur?.effect === "DENY" ? "✕" : ""}
                      </button>
                      {dup && <small>중복</small>}
                      {cur?.effect === "ALLOW" && c.ownership && !c.self_only && (
                        <select aria-label={`${c.label} 범위`} value={cur.ownership} disabled={p.readOnly} onChange={(e) => /* SAFETY: 선택지는 ANY·SELF 두 개뿐이다. */ p.onCustom(c.action, { ...cur, ownership: e.target.value as Ownership })}>
                          <option value="ANY">다른 사람 포함</option>
                          <option value="SELF">본인</option>
                        </select>
                      )}
                    </span>
                  </td>
                  {roles.map((r, i) => {
                    const self = lines[i]?.ownership === "SELF";

                    return (
                      <td key={r.name} className={p.assigned.includes(r.name) ? "role-on" : "role-off"}>
                        {lines[i] && <span role="img" aria-label={`${r.label} 역할로 허용${self ? "(본인)" : ""}`}>✓{self && " 본인"}</span>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        );
      })}
    </table>
  );
}
