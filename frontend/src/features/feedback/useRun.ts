import { useState } from "react";
import { showError } from "./feedback";

/** 저장 요청 fn을 보내고 reload로 목록을 다시 읽는다. run은 저장이 실패하면 오류 글을 남기고 false를 돌려준다. */
export function useRun<R>(reload: () => Promise<R>) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run<T>(fn: () => Promise<T>) {
    setError("");
    setBusy(true);

    try {
      await fn();
    } catch (e) {
      setError(showError(e));
      setBusy(false);

      return false;
    }

    // 저장은 끝났다. 목록을 다시 못 읽어도 true를 돌려 입력을 비운다: 같은 요청을 새 키로 또 보내지 않게
    await reload().catch((e) => setError(showError(e)));
    setBusy(false);

    return true;
  }

  return { run, busy, error, setError };
}
