import { useEffect, useRef } from "react";

/** 목록 첫 등장(A-213): 처음 내용을 그린 그 한 번만 true. 다시 그릴 때(거르기 등)는 움직이지 않는다 */
export function useFirstRender(ready: boolean) {
  const first = useRef<boolean | null>(null);

  if (ready && first.current === null) first.current = true;

  useEffect(() => { if (ready && first.current) first.current = false; });

  return !!first.current;
}
