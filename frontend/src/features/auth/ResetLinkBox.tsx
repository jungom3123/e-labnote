import { useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { snackbar } from "../feedback/feedback";

export type ResetLink = { uid: string; token: string; expires_in_seconds: number };

export const issueResetLink = (userId: string) => api.post<ResetLink>(`/users/${userId}/password-reset-link`, {}, newRequestKey());

/** 발급 직후 한 번만 보여 주는 재설정 링크. 서버는 URL을 모르므로 이 화면의 주소로 조립한다. 토큰은 해시에만 둔다. */
export function ResetLinkBox({ link }: { link: ResetLink }) {
  const [copyFailed, setCopyFailed] = useState(false);
  const url = `${location.origin}/#/reset-password?uid=${encodeURIComponent(link.uid)}&token=${encodeURIComponent(link.token)}`;

  async function copy() {
    setCopyFailed(false);

    try {
      await navigator.clipboard.writeText(url);
      snackbar("복사했어요.");
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <div className="stack">
      <div className="field-row">
        <input className="grow" aria-label="재설정 링크" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" onClick={copy}>복사</button>
      </div>
      <small className="caption" data-keep-caption>이 링크는 지금 한 번만 표시돼요. 본인에게 직접 전달하세요. 24시간 뒤 또는 한 번 쓰면 무효가 돼요.</small>
      {copyFailed && <p role="alert">복사하지 못했어요. 입력란을 선택해 직접 복사하세요.</p>}
    </div>
  );
}
