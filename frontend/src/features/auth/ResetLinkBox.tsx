import { useState } from "react";
import { api, newRequestKey } from "../../api/client";

export type ResetLink = { uid: string; token: string; expires_in_seconds: number };

export const issueResetLink = (userId: string) => api.post<ResetLink>(`/users/${userId}/password-reset-link`, {}, newRequestKey());

/** 발급 직후 한 번만 보여 주는 재설정 링크. 서버는 URL을 모르므로 이 화면의 주소로 조립한다. 토큰은 해시에만 둔다. */
export function ResetLinkBox({ link }: { link: ResetLink }) {
  const [copyFailed, setCopyFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}/#/reset-password?uid=${encodeURIComponent(link.uid)}&token=${encodeURIComponent(link.token)}`;

  async function copy() {
    setCopied(false);
    setCopyFailed(false);

    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <input aria-label="재설정 링크" readOnly value={url} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
        <button type="button" onClick={copy}>복사</button>
      </div>
      <small className="caption">이 링크는 지금 한 번만 표시됩니다. 본인에게 직접 전달하세요. 24시간 뒤 또는 한 번 쓰면 무효가 됩니다.</small>
      {copied && <small>복사했습니다.</small>}
      {copyFailed && <p role="alert">복사하지 못했습니다. 입력란을 선택해 직접 복사하세요.</p>}
    </div>
  );
}
