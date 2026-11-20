import { useEffect, useState, type KeyboardEvent } from "react";
import { showError } from "../feedback/feedback";

/**
 * 검색 자동완성 상태: 입력이 멈추고 200 ms 뒤 search(query)를 부르고, 늦게 온 옛 응답은 버린다. query가 ""이면 목록을 닫는다.
 * search가 바뀌면 다시 검색하므로 모듈 함수나 useCallback으로 넘긴다.
 */
export function useSuggestions<T>(query: string, search: (q: string) => Promise<T[]>) {
  const [found, setFound] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [done, setDone] = useState(""); // 검색이 끝난 검색어: 일치 없음 안내는 검색어가 바뀔 때까지 남는다

  useEffect(() => {
    if (!query) {
      setFound([]); setOpen(false); setActive(-1);

      return;
    }

    let live = true;

    const t = setTimeout(() => search(query).then(
      (r) => { if (live) { setFound(r); setDone(query); setOpen(true); setActive(-1); } },
      (e) => { if (live) { setFound([]); setOpen(false); showError(e); } }, // 검색 실패는 '일치 없음'이 아니다
    ), 200);

    return () => { live = false; clearTimeout(t); };
  }, [query, search]);

  const move = (d: number) => setActive((a) => Math.min(found.length - 1, Math.max(0, a + d)));

  /** 화살표로 고를 줄을 옮기고 Esc로 목록을 닫는다. 이 키들을 처리했으면 true */
  function navigate(e: KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Escape") setOpen(false);
    else return false;

    return true;
  }

  return { found, setFound, open, setOpen, active, done, navigate };
}
