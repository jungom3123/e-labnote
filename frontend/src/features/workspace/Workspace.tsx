import { createContext, createElement, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { foldSidebar } from "../sidebar/StepSidebar";
import { close, dump, isSplit, load, MAX_TABS, open, RATIO_MAX, RATIO_MIN, setRatio, setTitle, setZoom, tabDomId, tabKey, toggleSplit, type Pane, type WS } from "./state";

const STORE = "eln:workspace:";
const NARROW = "(max-width: 767px)";

let persist = true; // 로그아웃이 시작되면 끄고, 다음 로그인(keepUser 있음)에서 켠다. 로그아웃 뒤 키가 다시 생기지 않게

/** 로그아웃(인자 없음)·로그인 직후(keepUser): 남의(keepUser가 아닌) 작업 공간 키를 지운다(4.2). */
export function clearWorkspace(keepUser?: string) {
  persist = keepUser !== undefined;
  foldSidebar(); // 다시 로그인해도 사이드바는 접힌 채로 시작한다(A-119)

  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(STORE) && k !== STORE + keepUser) sessionStorage.removeItem(k);
  } catch {
    // 저장소를 못 써도 탭은 메모리로 동작한다
  }
}

const read = (k: string) => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};

/** 화면이 자기 탭에 알리는 길(5.1). 작업 공간 밖에서는 null. */
export type TabApi = { split: boolean; visible: boolean; setTitle: (title: string) => void; setDirty: (dirty: boolean) => void; close: () => void };

const TabCtx = createContext<TabApi | null>(null);

export const useTab = (): TabApi | null => useContext(TabCtx);

const onNarrow = (cb: () => void) => {
  const m = matchMedia(NARROW);

  m.addEventListener("change", cb);

  return () => m.removeEventListener("change", cb);
};

export type WorkspaceApi = ReturnType<typeof useWorkspace>;

// 오류 배너의 새로고침이 확인 창을 띄울지 정한다. 탭 새로 고침이 쓰는 추적(dirtyOf·inputSeen)을 그대로 읽는다
let unsaved = () => false;

export const hasUnsavedInput = () => unsaved();

/** 탭 상태 + 탭마다 문서 밖에 두는 화면 보관소. Signed에서 한 번 만들어 TabBar와 Workspace가 같이 쓴다. */
export function useWorkspace(userId: string, hash: string, titleOf: (hash: string) => string, flash: (msg: string) => void) {
  const storeKey = STORE + userId;
  const [raw, setWs] = useState(() => open(load(read(storeKey)), hash, titleOf).ws);
  // 해시가 바뀐 첫 렌더부터 새 탭이 보이게 렌더에서 바로 따라간다(옛 탭이 잠깐 뜨지 않게). 상태에는 아래 효과가 반영한다
  // 이미 반영한 해시(탭을 닫은 직후 옛 해시가 잠깐 남아도 닫은 탭이 다시 열리지 않게)
  const done = useRef(hash);
  const ws = hash === done.current ? raw : open(raw, hash, titleOf).ws;
  const wsRef = useRef(ws);
  const scrolls = useRef(new Map<string, number>());
  const [nonce, setNonce] = useState<Record<string, number>>({});
  const narrow = useSyncExternalStore(onNarrow, () => matchMedia(NARROW).matches);
  const hosts = useRef(new Map<string, HTMLDivElement>());
  const everShown = useRef(new Set<string>());
  const inputSeen = useRef(new Set<string>());
  const dirtyOf = useRef(new Map<string, boolean>()); // 화면이 setDirty로 알린 값
  const apis = useRef(new Map<string, TabApi>());

  unsaved = () => [...everShown.current].some((k) => (dirtyOf.current.has(k) ? dirtyOf.current.get(k) : inputSeen.current.has(k)));

  const show = tabKey(hash) !== null;
  const split = isSplit(ws) && !narrow;
  const view: [string | null, string | null] = split ? ws.shown : [ws.shown[ws.focus], null];
  const activeKey = show ? view[split ? ws.focus : 0] : null;

  // 분할하면 펴 둔 사이드바도 접힌다. 창 폭(narrow)으로 칸 수가 바뀌는 것은 분할이 아니므로 ws 기준으로 본다
  const wantSplit = isSplit(ws);

  useLayoutEffect(() => { if (wantSplit) foldSidebar(); }, [wantSplit]);

  if (show) for (const k of view) if (k) everShown.current.add(k);

  const commit = useCallback((next: WS) => {
    wsRef.current = next;
    setWs(next);
  }, []);

  const forget = (key: string) => {
    hosts.current.delete(key);
    everShown.current.delete(key);
    inputSeen.current.delete(key);
    dirtyOf.current.delete(key);
    apis.current.delete(key);
    scrolls.current.delete(key);
    setNonce(({ [key]: _gone, ...rest }) => rest);
  };

  useEffect(() => {
    const r = open(wsRef.current, hash, titleOf);

    done.current = hash;
    commit(r.ws);

    if (r.closed) {
      forget(r.closed.key);
      flash(`탭이 ${MAX_TABS}개를 넘어 ‘${r.closed.title}’ 탭을 닫았습니다.`);
    }
  }, [hash]);

  const dumped = dump(ws);

  useEffect(() => {
    if (!persist) return;

    try {
      sessionStorage.setItem(storeKey, dumped);
    } catch {
      // 저장하지 못해도 메모리로 동작한다
    }
  }, [dumped]);

  const hostOf = (key: string) => {
    let h = hosts.current.get(key);

    if (!h) {
      h = document.createElement("div");
      h.className = "tab-host";

      // shortcut: 입력 이벤트가 있었으면 미저장으로 본다. 저장된 화면에서도 묻는다는 불만이 나오면 그 화면에 setDirty 한 줄
      // 보기만 바꾸는 칸(`data-view-only` 안: 개정본 고르기 등)은 저장할 입력이 아니다
      const seen = (e: Event) => { if (!dirtyOf.current.has(key) && !(e.target instanceof Element && e.target.closest("[data-view-only]"))) inputSeen.current.add(key); };

      h.addEventListener("input", seen);
      h.addEventListener("change", seen);
      hosts.current.set(key, h);
    }

    return h;
  };

  const closeTab = (key: string) => {
    // 주소는 이미 이 탭인데 hashchange가 아직 오지 않았으면 먼저 따라간다(안 그러면 닫은 뒤 늦게 온 hashchange가 다시 연다)
    const r = close(tabKey(location.hash) === key ? open(wsRef.current, location.hash, titleOf).ws : wsRef.current, key);

    forget(key);
    commit(r.ws);

    if (r.goto !== null) location.replace(r.goto);
  };

  const refresh = (key: string) => {
    const tab = wsRef.current.tabs.find((t) => t.key === key);

    if (!tab || !everShown.current.has(key)) return;

    const dirty = dirtyOf.current.has(key) ? dirtyOf.current.get(key) : inputSeen.current.has(key);

    if (dirty && !window.confirm(`‘${tab.title}’ 탭에 저장하지 않은 입력이 있습니다. 새로 고치면 사라집니다. 새로 고칠까요?`)) return;

    inputSeen.current.delete(key);
    dirtyOf.current.delete(key);
    setNonce((n) => ({ ...n, [key]: (n[key] ?? 0) + 1 }));
    flash(`‘${tab.title}’ 탭을 새로 고쳤습니다.`);
  };

  const apiFor = (key: string): TabApi => {
    const cached = apis.current.get(key);

    const visible = show && view.includes(key);

    if (cached && cached.split === split && cached.visible === visible) return cached;

    const api: TabApi = {
      split,
      visible, // 칸에 보이는 중인가. 숨은 탭은 주기 요청을 멈춘다(보일 때 자동으로 다시 읽지는 않는다, A-98)
      setTitle: (title) => {
        const next = setTitle(wsRef.current, key, title);

        if (next !== wsRef.current) commit(next);
      },
      setDirty: (d) => { dirtyOf.current.set(key, d); },
      close: () => closeTab(key),
    };

    apis.current.set(key, api);

    return api;
  };

  const focusPane = (pane: Pane) => {
    const t = wsRef.current.tabs.find((x) => x.key === wsRef.current.shown[pane]);

    if (t && location.hash !== t.hash) location.hash = t.hash;
  };

  return {
    ws, narrow, split, view, show, activeKey, nonce, scrolls: scrolls.current, everShown: everShown.current, hostOf, apiFor, refresh, closeTab, focusPane,
    toggleSplit: () => commit(toggleSplit(wsRef.current)),
    setRatio: (r: number) => commit(setRatio(wsRef.current, Math.round(r))),
    setZoom: (pane: Pane, z: number) => commit(setZoom(wsRef.current, pane, z)),
  };
}

const SIDE = ["왼쪽", "오른쪽"];

/** 칸(들). 숨은 탭도 마운트한 채 두고(문서 밖 포털), 보이는 탭만 칸에 붙인다(3.3). */
export function Workspace({ w, render }: { w: WorkspaceApi; render: (hash: string) => ReactNode }) {
  const area = useRef<HTMLDivElement>(null);
  const slots = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const panes = [useRef<HTMLElement>(null), useRef<HTMLElement>(null)];
  const attached = useRef<(string | null)[]>([null, null]);
  const scrolls = { current: w.scrolls };

  useLayoutEffect(() => {
    w.view.forEach((key, i) => {
      const el = slots[i].current;
      const pane = panes[i].current;

      if (!el || !pane) return;

      const host = key ? w.hostOf(key) : null;

      if (el.firstChild === host) return;

      // 뗄 때 스크롤 위치를 적고 붙일 때 되돌린다(한 칸은 창, 분할은 칸이 스크롤)
      const at = () => (w.split ? pane.scrollTop : window.scrollY);
      const old = attached.current[i];

      if (old && el.firstChild) scrolls.current.set(old, at());

      if (host) el.replaceChildren(host);
      else el.replaceChildren();

      attached.current[i] = key;

      const y = (key && scrolls.current.get(key)) || 0;

      if (w.split) pane.scrollTop = y;
      else window.scrollTo(0, y);
    });
  });

  // 칸 안 화면은 포털이라 React 이벤트가 칸까지 올라오지 않는다. 칸을 누르거나 포커스가 들어가면 그 칸이 초점 칸(3.4)이라 DOM 듣기를 쓴다
  useEffect(() => {
    if (!w.split) return;

    const off = panes.map((p, i) => {
      const on = () => w.focusPane(i === 1 ? 1 : 0);

      p.current?.addEventListener("pointerdown", on, true);
      p.current?.addEventListener("focusin", on, true);

      return () => {
        p.current?.removeEventListener("pointerdown", on, true);
        p.current?.removeEventListener("focusin", on, true);
      };
    });

    return () => off.forEach((f) => f());
  });

  const portals = w.ws.tabs.flatMap((t) => (w.everShown.has(t.key)
    ? [createPortal(createElement(TabCtx.Provider, { value: w.apiFor(t.key) }, render(t.hash)), w.hostOf(t.key), `${t.key}:${w.nonce[t.key] ?? 0}`)]
    : []));

  const rect = () => area.current!.getBoundingClientRect();

  const drag = (e: React.PointerEvent) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) w.setRatio(((e.clientX - rect().left) / rect().width) * 100);
  };

  const keys = (e: React.KeyboardEvent) => {
    const to = { ArrowLeft: w.ws.ratio - 2, ArrowRight: w.ws.ratio + 2, Home: RATIO_MIN, End: RATIO_MAX, Enter: 50 }[e.key];

    if (to === undefined) return;

    e.preventDefault();
    w.setRatio(to);
  };

  const paneOf = (i: Pane) => {
    const key = w.view[i];
    const zoom = w.narrow ? 100 : w.ws.zoom[i];
    // SAFETY: CSS 변수 이름(--pane-zoom)은 CSSProperties 키가 아니라 단언이 필요하다. 머리줄 높이를 배율만큼 나누는 데 쓴다(T41).
    const zoomStyle = { zoom: zoom / 100, "--pane-zoom": zoom / 100 } as CSSProperties;

    return (
      <section key={i} ref={panes[i]} role="tabpanel" id={`pane-${i}`} aria-labelledby={key ? tabDomId(key) : undefined} className="pane" data-focus={w.split && w.ws.focus === i ? "" : undefined}>
        <div ref={slots[i]} className="pane-zoom" style={zoomStyle} />
      </section>
    );
  };

  // shortcut: 분할 중에는 보이는 <main>이 둘이다(각각 이름 붙은 tabpanel 안). 접근성 점검에서 걸리면 화면의 <main>을 div로 바꾸고 칸을 main으로(spec 3.3)
  return (
    <>
      {w.show && (
        <div ref={area} className={w.split ? "workspace split" : "workspace"} style={{ gridTemplateColumns: w.split ? `${w.ws.ratio}fr 8px ${100 - w.ws.ratio}fr` : undefined }}>
          {paneOf(0)}
          {w.split && (
            <div className="splitter">
              <div role="separator" aria-orientation="vertical" aria-label="칸 너비" aria-valuemin={RATIO_MIN} aria-valuemax={RATIO_MAX} aria-valuenow={w.ws.ratio} tabIndex={0}
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={drag} onKeyDown={keys} />
              <div className="splitter-buttons">
                <button type="button" aria-label="왼쪽 칸 좁히기" onClick={() => w.setRatio(w.ws.ratio - 5)}>‹</button>
                <button type="button" aria-label="왼쪽 칸 넓히기" onClick={() => w.setRatio(w.ws.ratio + 5)}>›</button>
              </div>
            </div>
          )}
          {w.split && paneOf(1)}
        </div>
      )}
      {portals}
    </>
  );
}

export { SIDE };
