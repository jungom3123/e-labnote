import type { ReactNode } from "react";

/** 제목 아래 기본 정보: 무엇인지 이름을 붙여 한 줄씩 띄운다(A-225, T56). 값이 없는 항목은 그리지 않는다 */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return <dl className="facts">{items.filter(([, v]) => v != null && v !== "").map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
