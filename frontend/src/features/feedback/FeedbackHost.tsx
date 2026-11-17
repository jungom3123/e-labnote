import { useEffect, useSyncExternalStore } from "react";
import { hasUnsavedInput } from "../workspace/Workspace";
import { dismiss, getState, subscribe } from "./feedback";

/** 오류 배너 + 완료 화면 + 스낵바. App에 한 번만 둔다(로그인 화면에서도 보이게). 배너가 문서 맨 앞이라 Tab 순서도 맨 앞이다. */
export function Feedback() {
  const s = useSyncExternalStore(subscribe, getState);

  // 완료 화면은 아무 곳이나 누르거나 아무 키나 누르면 닫히고, 그 입력은 아래 화면에 전달하지 않는다
  useEffect(() => {
    if (!s.celebrate) return;
    const close = (e: Event) => { e.stopPropagation(); e.preventDefault(); dismiss("celebrate"); };
    const events = ["keydown", "pointerdown", "click"] as const;

    events.forEach((n) => addEventListener(n, close, true));

    return () => events.forEach((n) => removeEventListener(n, close, true));
  }, [s.celebrate]);

  function reload() {
    if (hasUnsavedInput() && !confirm("저장하지 않은 입력이 사라질 수 있습니다. 새로 고칠까요?")) return;

    location.reload();
  }

  return (
    <>
      {s.banner && (
        <div role="alert" key={s.bannerKey} className="error-banner">
          <span>{s.banner}</span>
          <button type="button" onClick={reload}>새로고침</button>
          <button type="button" className="text" aria-label="오류 알림 닫기" onClick={() => dismiss("banner")}>닫기</button>
        </div>
      )}
      {/* 늘 있는 알림 영역이라야 글이 채워질 때 읽힌다. 화면에 보이는 완료 화면은 읽기 프로그램에서 숨긴다 */}
      <p role="status" aria-live="polite" className="sr-only">{s.celebrate}</p>
      <div aria-hidden="true" className="celebrate" hidden={!s.celebrate}>
        <svg viewBox="0 0 96 96">
          <circle cx="48" cy="48" r="48" />
          <path d="M28 50 L42 64 L68 34" />
        </svg>
        <p>{s.celebrate}</p>
      </div>
    </>
  );
}

/** 4초 스낵바(흐린 타일 안내 A-46·탭 안내). 늘 있는 알림 영역이라야 화면 읽기 프로그램이 바뀐 글을 읽는다. 로그인한 뒤 화면에만 둔다 */
export function Snackbar() {
  const s = useSyncExternalStore(subscribe, getState);

  return <p role="status" aria-live="polite" className="toast">{s.snack}</p>;
}
