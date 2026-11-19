import { useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";

export type Prefs = { muted_kinds: string[]; auto_read_processed: boolean; hide_read_after_days: number | null; grouping: "NOTE" | "TIME"; show_unread_badge: boolean };

const MUTABLE: [string, string][] = [["REVIEW_APPROVED", "승인 알림"], ["REVIEW_RETURNED", "반려 알림"]];

/** 알림 설정 본문. 알림 화면의 설정 창(onCancel 있음: 아래 줄에 취소 + 주요 저장)과 홈의 화면 설정 창(보통 저장 버튼)이 같이 쓴다. */
export function NotificationSettings({ prefs, onSaved, onCancel }: { prefs: Prefs; onSaved: (p: Prefs) => void; onCancel?: () => void }) {
  const [draft, setDraft] = useState(prefs);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const set = (patch: Partial<Prefs>) => { setDraft({ ...draft, ...patch }); setDone(""); };

  async function save() {
    setError("");

    try {
      onSaved(await api.put<Prefs>("/notifications/preferences", draft, newRequestKey()));

      if (!onCancel) setDone("알림 설정을 저장했습니다."); // 창이 닫히면 알림 화면이 스낵바로 알린다
    } catch (e) {
      setError(showError(e));
    }
  }

  const body = (
    <>
      <fieldset>
        <legend>받을 알림</legend>
        <label className="wide"><input type="checkbox" checked disabled /> 검토 요청 알림(끌 수 없음)</label>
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
      <label>
        읽은 알림 숨기기
        <select value={draft.hide_read_after_days ?? ""} onChange={(e) => set({ hide_read_after_days: e.target.value ? Number(e.target.value) : null })}>
          <option value="">숨기지 않음</option><option value="7">7일 뒤</option><option value="30">30일 뒤</option><option value="90">90일 뒤</option>
        </select>
      </label>
      <label>
        보기 방식
        <select value={draft.grouping} onChange={(e) => /* SAFETY: 선택지는 Prefs["grouping"] 값(NOTE·TIME)뿐이다. */ set({ grouping: e.target.value as Prefs["grouping"] })}>
          <option value="NOTE">보고서별 묶음</option><option value="TIME">시간순</option>
        </select>
      </label>
      <label className="wide">
        <input type="checkbox" checked={draft.show_unread_badge} onChange={(e) => set({ show_unread_badge: e.target.checked })} /> 메뉴에 안 읽은 알림 수 표시
      </label>
      <small className="caption">숨긴 알림도 기록은 지우지 않습니다. 이메일·메신저로는 보내지 않습니다.</small>
      {!onCancel && <LoadingButton onClick={save}>설정 저장</LoadingButton>}
      {done && <p role="status">{done}</p>}
      {error && <p role="alert">{error}</p>}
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
