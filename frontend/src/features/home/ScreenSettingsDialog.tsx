import { arrow, autoUpdate, computePosition, offset, shift } from "@floating-ui/dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import { snackbar } from "../feedback/feedback";
import { NotificationSettings, type Prefs } from "../notifications/NotificationSettings";
import { followsDark, setFollowDark } from "../theme/theme";

type Props = { failed: boolean; anchor: HTMLElement | null; onReorder: () => void; onClose: () => void };

/**
 * 화면 설정: 홈 아이콘 순서 변경(홈 그리드 편집 모드로 넘김, A-45), 알림 설정(독립 저장).
 * anchor(사이드바 설정 버튼)가 있으면 그 위 말풍선, 없으면(휴대폰 서랍은 닫힌 뒤) 화면 가운데. 닫을 때는 줄어드는 전환이 끝난 뒤 onClose.
 */
export function ScreenSettingsDialog({ failed, anchor, onReorder, onClose }: Props) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [closing, setClosing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const tail = useRef<HTMLSpanElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const close = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? onClose() : setClosing(true));
  const latestClose = useRef(close);

  latestClose.current = close;

  useLayoutEffect(() => {
    const el = box.current!;

    if (!anchor) return;

    const place = () => computePosition(anchor, el, { placement: "top-start", strategy: "fixed", middleware: [offset(12), shift({ padding: 8 }), arrow({ element: tail.current! })] }).then(({ x, y, middlewareData }) => {
      const ax = middlewareData.arrow?.x ?? 0;

      Object.assign(el.style, { left: `${x}px`, top: `${y}px`, transformOrigin: `${ax + 6}px bottom` });
      tail.current!.style.left = `${ax}px`;
    });

    return autoUpdate(anchor, el, () => void place());
  }, [anchor]);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    // 저장 중 버튼이 잠겨 포커스를 잃어도 Esc가 먹도록 문서에서 듣는다
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") latestClose.current(); };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { api.get<Prefs>("/notifications/preferences").then(setPrefs, () => setPrefs(null)); }, []);

  const saved = (p: Prefs) => {
    setPrefs(p);
    snackbar("알림 설정을 저장했어요.");
    close();
  };

  return (
    <div ref={box} role="dialog" aria-label="화면 설정" aria-modal="true" className="dialog settings-dialog" data-anchored={anchor ? "" : undefined} data-closing={closing ? "" : undefined}
      onAnimationEnd={(e) => { if (closing && e.target === e.currentTarget) onClose(); }}>
      <div className="settings-scroll">
        <section className="settings-section">
          <h2 ref={heading} tabIndex={-1}>홈 아이콘</h2>
          {/* 배치를 못 읽었으면 기본값에서 시작한 순서로 저장된 배치를 덮어쓰지 않게 막는다 */}
          <div className="settings-actions"><button type="button" onClick={onReorder} disabled={failed}>홈 아이콘 순서 변경</button></div>
        </section>
        <section className="settings-section">
          <h2>화면</h2>
          <label className="check-label"><input type="checkbox" defaultChecked={followsDark()} onChange={(e) => setFollowDark(e.currentTarget.checked)} /> 기기가 어두운 모드면 어둡게</label>
        </section>
        <section className="settings-section">
          <h2>알림</h2>
          {prefs && <NotificationSettings prefs={prefs} onSaved={saved} onClose={close} />}
        </section>
        {/* 알림 설정을 못 읽었을 때만 창이 닫기를 따로 둔다. 읽었으면 닫기·설정 저장이 알림 설정 맨 아래 한 줄에 있다 */}
        {!prefs && <div className="settings-actions"><button type="button" onClick={close}>닫기</button></div>}
      </div>
      {anchor && <span ref={tail} className="settings-tail" aria-hidden="true" />}
    </div>
  );
}
