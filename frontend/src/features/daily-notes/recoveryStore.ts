/**
 * 서버 미전송 입력의 임시 복구 (기능 명세 5.3, O-11 결정 전 기본안).
 * 탭 메모리(sessionStorage)만 쓴다: 새로고침에는 남고 브라우저를 닫으면 사라진다.
 * 사용자·노트별로 격리하고 로그아웃·저장 성공 시 지운다. 이것은 백업이 아니다.
 * 관리 PC의 영구 로컬 저장은 O-11 결정 후 추가한다.
 */
const PREFIX = "eln:recovery:";

export type Recovery<F> = { form: F; baseVersion: number; at: string };

const key = (userId: string, noteId: string) => `${PREFIX}${userId}:${noteId}`;

export function saveRecovery<F>(userId: string, noteId: string, form: F, baseVersion: number) {
  try {
    sessionStorage.setItem(key(userId, noteId), JSON.stringify({ form, baseVersion, at: new Date().toISOString() }));
  } catch {
    // 저장 공간이 없거나 차단된 브라우저: 복구 없이 계속 작성한다
  }
}

export function loadRecovery<F>(userId: string, noteId: string): Recovery<F> | null {
  try {
    const raw = sessionStorage.getItem(key(userId, noteId));

    // SAFETY: 이 키는 같은 탭의 saveRecovery만 쓰므로 값은 Recovery<F> 모양이다.
    return raw ? (JSON.parse(raw) as Recovery<F>) : null;
  } catch {
    return null;
  }
}

export function clearRecovery(userId: string, noteId: string) {
  try {
    sessionStorage.removeItem(key(userId, noteId));
  } catch {
    /* 무시 */
  }
}

/** 로그아웃 때 이 탭의 모든 복구 내용을 지운다(다른 사용자에게 보이지 않도록). */
export function clearAllRecovery() {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
  } catch {
    /* 무시 */
  }
}
