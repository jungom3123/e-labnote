import { useEffect, useState } from "react";

const POLL_MS = 30_000;
const SLOW_MS = 2_000;
const TIMEOUT_MS = 5_000;

type Level = "ok" | "warn" | "down";

const LABEL: Record<Level, string> = { ok: "연결됨", warn: "느림", down: "연결 끊김" };

async function probe(): Promise<{ level: Level; label: string; detail: string }> {
  if (!navigator.onLine) return { level: "down", label: LABEL.down, detail: "이 기기가 네트워크에 연결되어 있지 않아요." };

  const t0 = performance.now();

  try {
    // 시간 초과 시 요청 자체를 끊어, 서버가 멈춰도 확인 요청이 쌓여 저장 요청을 막지 않게 한다
    const res = await fetch("/api/v1/health", { credentials: "same-origin", signal: AbortSignal.timeout(TIMEOUT_MS) });

    if (res.status >= 500) return { level: "down", label: LABEL.down, detail: "서버에 연결할 수 없어요. 저장이 되지 않을 수 있어요." };

    // 서버가 4xx로 답했다면 연결 자체는 살아 있다(세션 만료 등은 각 화면이 처리)
    if (!res.ok) return { level: "ok", label: LABEL.ok, detail: "서버와 연결되어 있어요." };

    const h: { maintenance: boolean } = (await res.json()).data;

    if (h.maintenance) return { level: "warn", label: "점검 중", detail: "백업·점검 중이라 저장이 잠시 막혀요. 입력 내용은 지워지지 않아요." };

    if (performance.now() - t0 > SLOW_MS) return { level: "warn", label: LABEL.warn, detail: "서버 응답이 느려요." };

    return { level: "ok", label: LABEL.ok, detail: "서버와 정상 연결되어 있어요." };
  } catch {
    return { level: "down", label: LABEL.down, detail: "서버에 연결할 수 없어요. 저장이 되지 않을 수 있어요." };
  }
}

/** 헤더 우측 연결 신호(초록·노랑·빨강). 색만으로 알리지 않도록 글자도 함께 보인다. */
export function ConnectionSignal() {
  const [state, setState] = useState<{ level: Level; label: string; detail: string } | null>(null);

  useEffect(() => {
    let alive = true;
    let seq = 0;

    // 늦게 끝난 이전 확인이 최신 결과를 덮지 않게 마지막 요청 결과만 쓴다
    const check = () => {
      const mine = ++seq;
      probe().then((s) => alive && mine === seq && setState(s));
    };

    const onVisible = () => document.visibilityState === "visible" && check();
    check();
    const timer = setInterval(check, POLL_MS);
    addEventListener("online", check);
    addEventListener("offline", check);
    addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      alive = false;
      clearInterval(timer);
      removeEventListener("online", check);
      removeEventListener("offline", check);
      removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!state) return null;

  return (
    <span className={`signal ${state.level}`} role="status" aria-label={`서버 연결: ${state.label}`} title={state.detail}>
      <span className="dot" aria-hidden="true" />
      {/* 정상은 점만 보이고 글자는 낭독기에만(A-192). 느림·점검·끊김은 글자로 알린다 */}
      <span className={state.level === "ok" ? "sr-only" : undefined}>{state.label}</span>
    </span>
  );
}
