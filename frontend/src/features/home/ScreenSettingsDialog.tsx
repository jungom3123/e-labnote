import { arrow, autoUpdate, computePosition, offset, shift, size } from "@floating-ui/dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import { banner, showError, snackbar } from "../feedback/feedback";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";
import { Avatar, saveAvatar, useAvatar } from "../nav/Avatar";
import { Hint } from "../nav/Hint";
import { AvatarCropDialog } from "../nav/AvatarCropDialog";
import { NotificationSettings, type Prefs } from "../notifications/NotificationSettings";
import { followsDark, setFollowDark } from "../theme/theme";
import { orderedItems, shortcutItems, type Layout, type LauncherId } from "./registry";

type Props = { me: { id: string; display_name: string }; failed: boolean; layout: Layout; onShortcuts: (ids: LauncherId[]) => Promise<Layout>; anchor: HTMLElement | null; onReorder: () => void; onClose: () => void };

/**
 * 화면 설정: 내 사진(자르기 창, T56), 홈 아이콘 순서 변경(홈 그리드 편집 모드로 넘김, A-45), 사이드바 바로 가기(고르면 바로 저장, T56), 알림 설정(독립 저장).
 * anchor(사이드바 설정 버튼)가 있으면 그 위 말풍선, 없으면(휴대폰 서랍은 닫힌 뒤) 화면 가운데. 닫을 때는 줄어드는 전환이 끝난 뒤 onClose.
 */
export function ScreenSettingsDialog({ me, failed, layout, onShortcuts, anchor, onReorder, onClose }: Props) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [prefsLoaded, setPrefsLoaded] = useState(false); // 실패해도 prefs는 null이라 읽는 중과 구분하려고 따로 둔다
  const photo = useAvatar(me.id);
  const fileInput = useRef<HTMLInputElement>(null);
  const [cropping, setCropping] = useState<File | null>(null);
  // 고른 칸은 바로 바뀌고 저장은 뒤에서 한다. 실패하면 저장된 값으로 되돌린다
  const [picked, setPicked] = useState(() => shortcutItems(layout).map((i) => i.id));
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

    // 설정 버튼 위 남은 높이 안에서 안쪽만 스크롤한다(구역이 늘어 창 위가 화면 밖으로 나가지 않게, T56)
    const fit = size({ padding: 8, apply: ({ availableHeight }) => {
      const pad = parseFloat(getComputedStyle(el).paddingTop) + parseFloat(getComputedStyle(el).paddingBottom);

      el.querySelector<HTMLElement>(".settings-scroll")!.style.maxHeight = `${Math.max(0, availableHeight - pad)}px`;
    } });

    const place = () => computePosition(anchor, el, { placement: "top-start", strategy: "fixed", middleware: [offset(12), shift({ padding: 8 }), fit, arrow({ element: tail.current! })] }).then(({ x, y, middlewareData }) => {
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
  useEffect(() => { api.get<Prefs>("/notifications/preferences").then(setPrefs, () => setPrefs(null)).finally(() => setPrefsLoaded(true)); }, []);

  // 바로 가기는 고르는 즉시 저장한다(잠그지 않아 키보드 포커스가 남는다). 5개를 고르면 나머지는 잠근다
  // shortcut: 아주 빠르게 연달아 바꾸면 응답 순서가 뒤바뀔 수 있다, 문제가 보이면 저장을 줄 세운다
  const pick = (id: LauncherId, on: boolean) => {
    const next = orderedItems(layout).map((i) => i.id).filter((x) => (x === id ? on : picked.includes(x)));

    setPicked(next);
    onShortcuts(next).catch((e) => {
      const m = showError(e);

      if (m) banner(m);
      setPicked(shortcutItems(layout).map((i) => i.id));
    });
  };

  const clearPhoto = () => saveAvatar(null).catch((e) => {
    const m = showError(e);

    if (m) banner(m);
  });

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
          <h2 ref={heading} tabIndex={-1}>사진</h2>
          {/* 의견·사이드바의 동그라미. 바꾸면 지난 의견까지 새 사진으로 보인다 */}
          <div className="settings-actions photo-row">
            <Avatar userId={me.id} name={me.display_name} />
            <button type="button" onClick={() => fileInput.current?.click()}>올리기</button>
            {photo && <button type="button" onClick={clearPhoto}>지우기</button>}
            <input ref={fileInput} className="sr-only" type="file" accept="image/*" tabIndex={-1} aria-hidden="true"
              onChange={(e) => { setCropping(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          </div>
          {cropping && <AvatarCropDialog file={cropping} onClose={() => setCropping(null)} />}
        </section>
        <section className="settings-section">
          <h2>홈 아이콘</h2>
          {/* 배치를 못 읽었으면 기본값에서 시작한 순서로 저장된 배치를 덮어쓰지 않게 막는다 */}
          <div className="settings-actions"><button type="button" onClick={onReorder} disabled={failed}>홈 아이콘 순서 변경</button></div>
        </section>
        <section className="settings-section" aria-labelledby="settings-shortcuts">
          <h2 id="settings-shortcuts">바로 가기 <Hint kind="info" text="사이드바에 5개까지 보여요." /></h2>
          <div className="shortcut-picks">
            {orderedItems(layout).map((i) => {
              const on = picked.includes(i.id);

              return (
                <label key={i.id} className="check-label">
                  <input type="checkbox" checked={on} disabled={failed || (!on && picked.length >= 5)} onChange={(e) => pick(i.id, e.currentTarget.checked)} /> {i.label}
                </label>
              );
            })}
          </div>
        </section>
        <section className="settings-section">
          <h2>화면</h2>
          <label className="check-label"><input type="checkbox" defaultChecked={followsDark()} onChange={(e) => setFollowDark(e.currentTarget.checked)} /> 기기가 어두운 모드면 어둡게</label>
        </section>
        <section className="settings-section">
          <h2>알림</h2>
          {!prefsLoaded && <Skeleton><SkeletonLines /></Skeleton>}
          {prefs && <NotificationSettings prefs={prefs} onSaved={saved} onClose={close} />}
        </section>
        {/* 알림 설정을 못 읽었을 때만 창이 닫기를 따로 둔다. 읽었으면 닫기·설정 저장이 알림 설정 맨 아래 한 줄에 있다 */}
        {!prefs && <div className="settings-actions"><button type="button" onClick={close}>닫기</button></div>}
      </div>
      {anchor && <span ref={tail} className="settings-tail" aria-hidden="true" />}
    </div>
  );
}
