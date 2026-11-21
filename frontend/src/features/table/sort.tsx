import { ReactNode, useMemo, useState } from "react";

export type SortState<K extends string> = { key: K; dir: "asc" | "desc" } | null; // null = 서버가 준 순서

type Cell = string | number | null;

function compare(a: Cell, b: Cell): number {
  return String(a).localeCompare(String(b), "ko", { numeric: true }); // numeric: 숫자도 자릿수대로 비교된다
}

/** 화면에 받은 행만 정렬한다(서버에 다시 묻지 않는다). 오름 → 내림 → 원래 순서. 저장하지 않는다. */
export function useSort<T, K extends string>(rows: T[], value: (row: T, key: K) => Cell) {
  const [sort, setSort] = useState<SortState<K>>(null);

  const sorted = useMemo(() => {
    if (!sort) return rows;

    const sign = sort.dir === "asc" ? 1 : -1;
    const empty = (v: Cell) => v === null || v === "";

    return [...rows].sort((x, y) => {
      const a = value(x, sort.key);
      const b = value(y, sort.key);

      if (empty(a) || empty(b)) return Number(empty(a)) - Number(empty(b)); // 빈 값은 어느 방향이든 맨 뒤

      return sign * compare(a, b);
    });
  }, [rows, sort]); // value는 렌더마다 새로 만들어도 결과가 같다

  const toggle = (key: K) => setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));

  return { sorted, sort, toggle };
}

/** 정렬 머리 칸: <th scope="col" aria-sort> 안의 버튼 하나. 방향은 aria-sort와 글자(▲·▼)로 말한다. */
export function SortTh<K extends string>(props: { k: K; sort: SortState<K>; onToggle: (key: K) => void; className?: string; children: ReactNode }) {
  const on = props.sort?.key === props.k ? props.sort.dir : null;

  return (
    <th scope="col" aria-sort={on === "asc" ? "ascending" : on === "desc" ? "descending" : "none"} className={props.className}>
      <button type="button" className="sort" onClick={() => props.onToggle(props.k)}>
        {props.children}<span aria-hidden="true">{on === "asc" ? "▲" : on === "desc" ? "▼" : ""}</span>
      </button>
    </th>
  );
}
