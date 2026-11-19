import { useEffect, type RefObject } from "react";

/** 붙박이 머리줄 높이를 `--header-h`로 알린다. 사이드바가 머리줄 바로 아래에 서도록(T41). */
export function useHeaderHeight(head: RefObject<HTMLElement>) {
  useEffect(() => {
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty("--header-h", `${head.current!.offsetHeight}px`));

    ro.observe(head.current!);

    return () => {
      ro.disconnect();
      root.style.removeProperty("--header-h");
    };
  }, []);
}
