import { useEffect, useState } from "react";
import { api, ApiError } from "../../api/client";

const POLL_MS = 30_000;
const SLOW_MS = 2_000;
const TIMEOUT_MS = 5_000;

type Level = "ok" | "warn" | "down";

const LABEL: Record<Level, string> = { ok: "연결됨", warn: "느림", down: "연결 끊김" };

async function probe(): Promise<{ level: Level; label: string; detail: string }> {
  if (!navigator.onLine) return { level: "down", label: LABEL.down, detail: "이 기기가 네트워크에 연결되어 있지 않습니다." };

  const t0 = performance.now();

  try {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS));

    const h = await Promise.race([api.get<{ maintenance: boolean }>("/health"), timeout]);

    if (h.maintenance) return { level: "warn", label: "점검 중", detail: "백업·점검 중이라 저장이 잠시 막힙니다. 입력 내용은 지워지지 않습니다." };

    if (performance.now() - t0 > SLOW_MS) return { level: "warn", label: LABEL.warn, detail: "서버 응답이 느립니다." };

    return { level: "ok", label: LABEL.ok, detail: "서버와 정상 연결되어 있습니다." };
  } catch (e) {
    // 서버가 4xx로 답했다면 연결 자체는 살아 있다(세션 만료 등은 각 화면이 처리)
    if (e instanceof ApiError && e.status < 500) return { level: "ok", label: LABEL.ok, detail: "서버와 연결되어 있습니다." };

    return { level: "down", label: LABEL.down, detail: "서버에 연결할 수 없습니다. 저장이 되지 않을 수 있습니다." };
  }
}

/** 헤더 우측 연결 신호(초록·노랑·빨강). 색만으로 알리지 않도록 글자도 함께 보인다. */
export function ConnectionSignal() {
  const [state, setState] = useState<{ level: Level; label: string; detail: string } | null>(null);

  useEffect(() => {
    let alive = true;
    const check = () => probe().then((s) => alive && setState(s));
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
      {state.label}
    </span>
  );
}
