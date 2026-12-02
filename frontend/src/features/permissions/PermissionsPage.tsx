import { Hint } from "../nav/Hint";
import { PageHead } from "../nav/PageHead";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { useEffect, useId, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { issueResetLink, ResetLink, ResetLinkBox } from "../auth/ResetLinkBox";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { SkeletonRows } from "../feedback/Skeleton";
import { HandoverDialog } from "./HandoverDialog";
import { FormDialog } from "../feedback/FormDialog";

type UserRow = {
  id: string; login_name: string; display_name: string; is_active: boolean; authz_epoch: number;
  manager: boolean; approver: boolean; author: boolean; handover_count: number;
};

type RolesView = { policy_version: string; users: UserRow[] };

const INITIALS_HELP = "영문 2~5자. 보고서 번호 앞에 붙어요(예: HGD-261111-1). 바꿔도 이미 만든 보고서 번호는 그대로예요.";

const errorText = showError;

/** 역할 화면(T35): Manager는 독립 역할, Author와 Approver는 계정마다 하나만 갖는다(모두 시스템 전체). 권한은 서버가 매 요청 검사한다. */
export function PermissionsPage() {
  const [view, setView] = useState<RolesView | null>(null);
  const [initials, setInitials] = useState(new Map<string, string>());
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [resetLink, setResetLink] = useState<{ userId: string; link: ResetLink } | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // 편집 창을 연 사용자(A-210)
  const [adding, setAdding] = useState(false);

  // 이니셜은 /roles에 없고 /users(Manager)에 있어 합친다(T32, A-84)
  const load = () => Promise.all([api.get<RolesView>("/roles"), api.get<{ id: string; initials: string }[]>("/users")]).then(
    ([roles, users]) => {
      setInitials(new Map(users.map((u) => [u.id, u.initials])));
      setView(roles);
    },
    (e) => setError(errorText(e)),
  );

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

  async function deactivate(u: UserRow, reason: string) {
    setError("");
    setMessage("");
    setDeactivating(true);

    try {
      await api.post(`/users/${u.id}/deactivate`, { reason }, newRequestKey());
      await load();
      setMessage("비활성화했어요.");
    } catch (e) {
      setError(errorText(e)); // 마지막 Manager 보호(409) 등 서버 문구 그대로
    } finally {
      setDeactivating(false);
    }
  }

  async function created(login: string) {
    setError("");
    await load();
    setMessage(`${login} 계정을 만들었어요.`);
  }

  return (
    <div className="page">
      {/* 사람 한 줄 표 + 편집 창, 계정 추가는 제목 줄 버튼 → 창(A-210) */}
      <PageHead title="사용자·권한" coach="계정과 역할을 설정해요."
        meta={<Hint kind="info" text="관리자는 사용자·권한·서버 관리, 검토자는 모든 프로젝트의 검토·승인, 작성자는 모든 프로젝트의 보고서 작성을 맡아요. 열람은 로그인한 모두에게 열려 있어요." />}>
        <button type="button" className="primary" onClick={() => setAdding(true)}>계정 추가</button>
      </PageHead>
      {adding && (
        <FormDialog title="계정 추가" extra={<Hint kind="help" text="관리자가 계정을 만들고 암호 설정 링크를 전해요. 받은 사람이 링크에서 암호를 정해요." />} onClose={() => setAdding(false)}>
          <AddUser onStart={() => setMessage("")} onCreated={created} onError={setError} />
          {error && <p role="alert">{error}</p>}
        </FormDialog>
      )}
      <section className="panel" aria-labelledby="users-title">
        <h2 id="users-title" className="sr-only">사용자</h2>
        <div className="scroll-x">
          <table className="data" aria-label="사용자">
            <thead><tr><th className="fill">이름</th><th>로그인 아이디</th><th>이니셜</th><th>역할</th><th className="row-act"><span className="sr-only">편집</span></th></tr></thead>
            {!view && !error ? <SkeletonRows cols={5} /> : (
            <tbody>
              {view?.users.map((u) => (
                <tr key={u.id}>
                  <td className="fill">{u.display_name}{!u.is_active && <> <span className="badge">비활성</span></>}</td>
                  <td>{u.login_name}</td>
                  <td>{initials.get(u.id) ?? ""}</td>
                  <td><span className="chip-list">{u.manager && <span className="badge info">관리자</span>}<span className="badge">{u.approver ? "검토자" : "작성자"}</span></span></td>
                  <td className="row-act"><button type="button" className="small" aria-label={`${u.display_name} 편집`} onClick={() => setEditing(u.id)}>편집</button></td>
                </tr>
              ))}
            </tbody>
            )}
          </table>
        </div>
      </section>
      {view?.users.filter((u) => u.id === editing).map((u) => (
        <FormDialog key={u.id} title={`${u.display_name} (${u.login_name})`} onClose={() => setEditing(null)}>
          <UserRoles key={`${u.id}:${u.authz_epoch}`} user={u} initials={initials.get(u.id) ?? ""} issuing={issuing} deactivating={deactivating}
            onIssue={() => issueLink(u.id)} onDeactivate={(r) => deactivate(u, r)} link={resetLink?.userId === u.id ? resetLink.link : null}
            onChanged={load}
            onSaved={async () => { setError(""); await load(); setMessage("저장했어요."); }}
            onConflict={async (text) => { setMessage(""); await load(); setError(text); }} />
          {message && <p role="status">{message}</p>}
          {error && <p role="alert">{error}</p>}
        </FormDialog>
      ))}
      {!editing && !adding && message && <p role="status">{message}</p>}
      {!editing && !adding && error && <p role="alert">{error}</p>}
    </div>
  );
}

function UserRoles({ user, initials, issuing, deactivating, onIssue, onDeactivate, link, onSaved, onConflict, onChanged }: {
  user: UserRow; initials: string; issuing: boolean; deactivating: boolean; onIssue: () => void; onDeactivate: (reason: string) => void; link: ResetLink | null;
  onSaved: () => Promise<void>; onConflict: (text: string) => Promise<void>; onChanged: () => void;
}) {
  const [manager, setManager] = useState(user.manager);
  const [approver, setApprover] = useState(user.approver);
  const [reason, setReason] = useState("");
  const [ini, setIni] = useState(initials);
  const [iniKey, setIniKey] = useState(newRequestKey);
  const [iniError, setIniError] = useState("");
  const [asking, setAsking] = useState(false);
  const [handing, setHanding] = useState(false);
  const [key, setKey] = useState(newRequestKey);
  const name = user.display_name;
  const off = !user.is_active;
  const handoverButton = user.handover_count > 0 && <div className="group"><button type="button" aria-label={`${name} 초안 인계`} onClick={() => setHanding(true)}>초안 인계 {user.handover_count}</button></div>;

  /** 이니셜과 역할을 버튼 하나로 저장한다(A-168). 이니셜만 바꿨으면 역할은 보내지 않는다. */
  async function save() {
    const iniChanged = !!ini.trim() && ini.trim() !== initials;

    if (iniChanged) {
      setIniError("");

      try {
        await api.patch(`/users/${user.id}`, { initials: ini.trim(), reason }, iniKey);
        setIniKey(newRequestKey());
      } catch (e) {
        setIniKey(newRequestKey());
        setIniError(errorText(e));

        return;
      }

      if (manager === user.manager && approver === user.approver) {
        await onSaved();

        return;
      }
    }

    try {
      await api.put(`/users/${user.id}/roles`,
        { manager, approver, author: !approver, expected_authz_epoch: user.authz_epoch, reason }, key);
      await onSaved();
    } catch (e) {
      setKey(newRequestKey());

      // 마지막 관리자 보호 등 서버 문구는 그대로, epoch 충돌은 다시 읽은 뒤 안내한다
      const epochConflict = e instanceof ApiError && e.code === "STATE_CONFLICT" && !e.message.includes("마지막 관리자");

      await onConflict(epochConflict ? "다른 관리자가 먼저 변경했어요. 최신 내용을 다시 불러왔으니 확인 후 저장하세요." : errorText(e));
    }
  }

  return (
    <section aria-label={`${name} 역할`} className="panel quiet">
      {off && <p><span className="badge">비활성</span></p>}
      <div className="field-row">
        <label className="check-label"><input type="checkbox" aria-label={`${name} 관리자`} checked={manager} disabled={off} onChange={(e) => setManager(e.target.checked)} /> 관리자</label>
        <div role="radiogroup" aria-label={`${name} 역할`} className="field-row">
          {([["작성자", false], ["검토자", true]] as const).map(([label, value]) => (
            <label key={label} className="check-label">
              <input type="radio" name={`role-${user.id}`} aria-label={`${name} ${label}`} checked={approver === value} disabled={off}
                onChange={() => setApprover(value)} /> {label}
            </label>
          ))}
        </div>
      </div>
      {!off && <div className="field-row"><InitialsInput label={`${name} 이니셜`} value={ini} onChange={setIni} />{iniError && <p role="alert">{iniError}</p>}</div>}
      {!off && (
        <>
          <label>
            변경 사유 <input aria-label={`${name} 변경 사유`} data-required aria-required="true" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="actions">
            {handoverButton}
            <div className="group"><button type="button" aria-label={`${name} 재설정 링크 발급`} onClick={onIssue} disabled={issuing}>재설정 링크 발급</button></div>
            <LoadingButton className="primary" aria-label={`${name} 저장`} onClick={save} disabled={!reason.trim()}>저장</LoadingButton>
          </div>
          {/* 위험 구역(A-210): 비활성화는 편집 창 맨 아래에만 */}
          <div className="danger-zone">
            <button type="button" className="danger" aria-label={`${name} 비활성화`} onClick={() => setAsking(true)} disabled={deactivating}>비활성화</button>
          </div>
        </>
      )}
      {off && handoverButton && <div className="actions">{handoverButton}</div>}
      {link && <ResetLinkBox link={link} />}
      {handing && <HandoverDialog userId={user.id} name={name} onChanged={onChanged} onClose={() => setHanding(false)} />}
      {asking && (
        <ConfirmDialog title={`${name}(${user.login_name}) 계정을 비활성화할까요?`} detail="이 사용자는 더 이상 로그인할 수 없어요. 과거 기록은 그대로 남아요."
          confirmLabel="비활성화" reason={{ label: "비활성화 사유" }} onConfirm={onDeactivate} onClose={() => setAsking(false)} />
      )}
    </section>
  );
}

/** 계정 추가(O-25): 서버가 초기 설정 링크를 한 번만 돌려준다. 암호는 입력받지도 보관하지도 않는다. */
function AddUser({ onStart, onCreated, onError }: { onStart: () => void; onCreated: (login: string) => Promise<void>; onError: (text: string) => void }) {
  const [login, setLogin] = useState("");
  const [display, setDisplay] = useState("");
  const [initials, setInitials] = useState("");
  const [key, setKey] = useState(newRequestKey);
  const [link, setLink] = useState<ResetLink | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setLink(null);
    onError("");
    onStart();

    try {
      const r = await api.post<{ setup: ResetLink | null }>("/users", { login_name: login, display_name: display, initials: initials.trim() || undefined }, key);

      setLink(r.setup);
      setLogin("");
      setDisplay("");
      setInitials("");
      setKey(newRequestKey());
      await onCreated(login.trim());
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="계정 추가" className="stack">
      <form onSubmit={submit} className="field-row">
        <label>로그인 아이디 <input data-required required autoComplete="off" value={login} onChange={(e) => setLogin(e.target.value)} /></label>
        <label>닉네임 <input data-required required autoComplete="off" value={display} onChange={(e) => setDisplay(e.target.value)} /></label>
        <InitialsInput label="이니셜" value={initials} onChange={setInitials} />
        <LoadingButton className="primary" type="submit" busy={busy} disabled={!login.trim() || !display.trim()}>추가</LoadingButton>
      </form>
      {link && (
        <ResetLinkBox link={link} />
      )}
    </section>
  );
}

/** 이니셜(A-84): 보고서 번호 앞에 붙는 값. 바꿔도 이미 만든 보고서 번호는 그대로다. 변경 사유는 역할 변경과 같은 칸을 쓴다. */
/** 이니셜 입력칸: 설명은 칸 밑이 아니라 라벨 옆 물음표 툴팁에 둔다(A-131). Hint가 버튼이라 라벨과 칸을 나눠 쓴다. */
function InitialsInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  const hintId = `${id}-help`;

  return (
    <div className="field">
      <span className="label-row"><label htmlFor={id}>이니셜</label><Hint id={hintId} text={INITIALS_HELP} /></span>
      <input id={id} aria-label={label} aria-describedby={hintId} autoComplete="off" maxLength={5} value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} />
    </div>
  );
}
