export type Level = "OK" | "WARN" | "FAILED" | "UNCHECKED";

// 색만으로 구분하지 않도록 숫자는 항상 글자로도 보여 준다
const COLOR: Record<Level, string> = {
  OK: "var(--color-primary-strong)",
  WARN: "var(--color-orange500)",
  FAILED: "var(--color-red800)",
  UNCHECKED: "var(--color-control-border)",
};

/** 가로 막대. label은 스크린리더용 이름이면서 막대 옆에 글자로도 보인다. */
export function Meter({ value, max, status, label }: { value: number; max: number; status: Level; label: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;

  return (
    <div className="meter-row">
      <div className="meter" role="img" aria-label={label}>
        <div className="meter-fill" style={{ width: `${pct}%`, background: COLOR[status] }} />
      </div>
      <span aria-hidden="true">{label}</span>
    </div>
  );
}

/** 세로 막대 여러 개. 막대 폭은 고정이고(1개여도 선처럼 늘어나지 않음), 값은 막대 아래에 글자로 보인다. */
export function Bars({ items, unit, name }: { items: { label: string; value: number; status: Level }[]; unit: string; name: string }) {
  const max = Math.max(...items.map((i) => i.value), 1);

  return (
    <div className="bars" role="img" aria-label={`${name}: ${items.length}회, 최대 ${max}${unit}`}>
      {items.map((it, i) => (
        <div key={i} className="bar-col" title={`${it.label}: ${it.value}${unit}`} aria-hidden="true">
          <div className="bar-track">
            <div className="bar" style={{ height: `${Math.max(3, (it.value / max) * 100)}%`, background: COLOR[it.status] }} />
          </div>
          <span>{it.value}{unit}</span>
        </div>
      ))}
    </div>
  );
}

/** 작은 꺾은선. 값이 2개 이상일 때만 쓴다. */
export function Sparkline({ values, unit, name }: { values: number[]; unit: string; name: string }) {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${22 - (hi === lo ? 10 : ((v - lo) / (hi - lo)) * 20)}`).join(" ");

  return (
    <svg viewBox="0 0 100 24" width="100%" height="24" preserveAspectRatio="none" role="img" aria-label={`${name}: 최근 ${values.length}회, 최저 ${lo}${unit}, 최고 ${hi}${unit}`}>
      <polyline points={points} fill="none" stroke="var(--color-primary-strong)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
