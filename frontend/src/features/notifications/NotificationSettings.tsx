import { useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { showError } from "../feedback/feedback";
import { Hint } from "../nav/Hint";
import { LoadingButton } from "../feedback/LoadingButton";

export type Prefs = { muted_kinds: string[]; auto_read_processed: boolean; hide_read_after_days: number | null; grouping: "NOTE" | "TIME"; show_unread_badge: boolean };

const MUTABLE: [string, string][] = [["REVIEW_APPROVED", "승인"], ["REVIEW_RETURNED", "반려"]];

/** 알림 설정 본문. 알림 화면의 설정 창(onCancel: 아래 줄에 취소 + 주요 저장)과 홈의 화면 설정 창(onClose: 맨 아래 줄에 닫기 + 주요 저장, A-152)이 같이 쓴다. */
export function NotificationSettings({ prefs, onSaved, onCancel, onClose }: { prefs: Prefs; onSaved: (p: Prefs) => void; onCancel?: () => void; onClose?: () => void }) {
  const [draft, setDraft] = useState(prefs);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const set = (patch: Partial<Prefs>) => { setDraft({ ...draft, ...patch }); setDone(""); };

  async function save() {
    setError("");

    try {
      onSaved(await api.put<Prefs>("/notifications/preferences", draft, newRequestKey()));

      if (!onCancel) setDone("알림 설정을 저장했어요."); // 창이 닫히면 알림 화면이 스낵바로 알린다
    } catch (e) {
      setError(showError(e));
    }
  }

  const body = (
    <>
      <fieldset>
        <legend>받을 알림</legend>
        <label className="wide"><input type="checkbox" checked disabled /> 검토 요청(끌 수 없음)</label>
        {MUTABLE.map(([kind, label]) => (
          <label key={kind} style={{ display: "block" }}>
            <input type="checkbox" checked={!draft.muted_kinds.includes(kind)}
              onChange={(e) => set({ muted_kinds: e.target.checked ? draft.muted_kinds.filter((k) => k !== kind) : [...draft.muted_kinds, kind] })} /> {label}
          </label>
        ))}
      </fieldset>
      <label className="wide">
        <input type="checkbox" checked={draft.auto_read_processed} onChange={(e) => set({ auto_read_processed: e.target.checked })} /> 이미 처리됐거나 이전 버전이 된 검토 요청은 읽은 것으로 보기
      </label>
      <div className="field">
        <span className="label-row"><label htmlFor="hide-read-days">읽은 알림 숨기기</label><Hint kind="info" text="숨긴 알림도 기록은 지우지 않아요. 이메일·메신저로는 보내지 않아요." /></span>
        <select id="hide-read-days" value={draft.hide_read_after_days ?? ""} onChange={(e) => set({ hide_read_after_days: e.target.value ? Number(e.target.value) : null })}>
          <option value="">숨기지 않음</option><option value="7">7일 뒤</option><option value="30">30일 뒤</option><option value="90">90일 뒤</option>
        </select>
      </div>
      <label className="wide">
        <input type="checkbox" checked={draft.show_unread_badge} onChange={(e) => set({ show_unread_badge: e.target.checked })} /> 메뉴에 안 읽은 알림 수 표시
      </label>
      {done && <p role="status">{done}</p>}
      {error && <p role="alert">{error}</p>}
      {onClose && (
        <div className="settings-actions split">
          <button type="button" onClick={onClose}>닫기</button>
          <LoadingButton className="primary" onClick={save}>설정 저장</LoadingButton>
        </div>
      )}
    </>
  );

  if (!onCancel) return body;

  return (
    <>
      <div className="modal-body">{body}</div>
      <div className="modal-foot">
        <button type="button" onClick={onCancel}>취소</button>
        <LoadingButton className="primary" onClick={save}>설정 저장</LoadingButton>
      </div>
    </>
  );
}
