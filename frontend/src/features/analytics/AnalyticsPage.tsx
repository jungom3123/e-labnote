import { useEffect, useState } from "react";
import { api, ApiError } from "../../api/client";
import { listProjects, Project } from "../projects/api";

type Point = { result_id: string; experiment_code: string; sample_code: string; value: string; unit: string; method: string; conditions: Record<string, string> };

type Summary = { unit: string; count: number; min: string; max: string; mean: string };

type Result = { metric_name: string; points: Point[]; summary: Summary[]; excluded: Record<string, number>; warnings: string[]; truncated: boolean };

type Chart = "point" | "line" | "bar";

const WARN = new Map(Object.entries({
  UNIT_MISMATCH: "단위가 서로 다른 결과가 섞여 있습니다. 단위별로 따로 보세요.",
  METHOD_MISMATCH: "측정 방법이 서로 다른 결과가 섞여 있습니다.",
  CONDITION_MISMATCH: "측정 조건이 서로 다른 결과가 섞여 있습니다.",
}));

const EXCLUDED = new Map(Object.entries({ NOT_MEASURED: "미측정", BELOW_LIMIT: "검출 한계 미만", ABOVE_LIMIT: "측정 범위 초과", INVALID: "무효" }));

// SC-13: 원본 결과 ID 기준 표와 간단한 점·선·막대 그래프(FR-024).
export function AnalyticsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [metrics, setMetrics] = useState<string[]>([]);
  const [metric, setMetric] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [unit, setUnit] = useState("");
  const [chart, setChart] = useState<Chart>("point");
  const [error, setError] = useState("");

  useEffect(() => { listProjects().then(setProjects, () => setProjects([])); }, []);
  useEffect(() => {
    setMetrics([]); setMetric(""); setResult(null);

    if (projectId) api.get<string[]>(`/analytics/metrics?project_id=${projectId}`).then(setMetrics, (e) => setError(String(e)));
  }, [projectId]);
  useEffect(() => {
    setResult(null); setError("");

    if (!projectId || !metric) return;
    api.get<Result>(`/analytics/measurements?project_id=${projectId}&metric_name=${encodeURIComponent(metric)}`).then((r) => {
      setResult(r);
      setUnit([...r.summary].sort((a, b) => b.count - a.count)[0]?.unit ?? ""); // 결과가 가장 많은 단위부터
    }, (e) => setError(e instanceof ApiError ? e.message : String(e)));
  }, [projectId, metric]);

  const shown = result?.points.filter((p) => p.unit === unit) ?? [];

  return (
    <main className="page">
      <h1>측정 결과 모아 보기</h1>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <label>
          프로젝트
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">선택</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <label>
          측정 항목
          <select value={metric} onChange={(e) => setMetric(e.target.value)} disabled={!metrics.length}>
            <option value="">선택</option>
            {metrics.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        {result && result.summary.length > 1 && (
          <label>
            단위
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              {result.summary.map((s) => <option key={s.unit} value={s.unit}>{s.unit}</option>)}
            </select>
          </label>
        )}
        <label>
          그래프 종류
          <select value={chart} onChange={(e) => /* SAFETY: 선택지는 Chart 값(point·line·bar)뿐이다. */ setChart(e.target.value as Chart)}>
            <option value="point">점</option><option value="line">선</option><option value="bar">막대</option>
          </select>
        </label>
      </div>
      {result && (
        <>
          {result.warnings.map((w) => <p key={w} role="alert" className="notice warn">{WARN.get(w) ?? w}</p>)}
          {Object.entries(result.excluded).map(([k, n]) => <small key={k} className="caption">{EXCLUDED.get(k) ?? k} {n}건은 값이 없어 집계에서 뺐습니다(0으로 세지 않음).</small>)}
          <table aria-label="요약">
            <thead><tr><th>단위</th><th>개수</th><th>최소</th><th>최대</th><th>평균</th></tr></thead>
            <tbody>{result.summary.map((s) => <tr key={s.unit}><td>{s.unit}</td><td>{s.count}</td><td>{s.min}</td><td>{s.max}</td><td>{s.mean}</td></tr>)}</tbody>
          </table>
          {shown.length > 0 && <MiniChart points={shown} kind={chart} label={`${result.metric_name} (${unit})`} />}
          <table aria-label="원본 결과">
            <thead><tr><th>실험</th><th>시료</th><th>값</th><th>단위</th><th>방법</th><th>결과 ID</th></tr></thead>
            <tbody>
              {result.points.map((p) => (
                <tr key={p.result_id}><td>{p.experiment_code}</td><td>{p.sample_code}</td><td>{p.value}</td><td>{p.unit}</td><td>{p.method}</td><td><small>{p.result_id.slice(0, 8)}</small></td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

function MiniChart({ points, kind, label }: { points: Point[]; kind: Chart; label: string }) {
  const W = 560, H = 220, P = 32;
  const values = points.map((p) => Number(p.value));
  const lo = Math.min(0, ...values), hi = Math.max(...values) || 1;
  const x = (i: number) => P + (points.length === 1 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (points.length - 1));
  const y = (v: number) => H - P - ((v - lo) / (hi - lo || 1)) * (H - 2 * P);
  const bw = Math.max(4, (W - 2 * P) / points.length / 2);

  return (
    <figure style={{ margin: "12px 0", maxWidth: "100%", overflowX: "auto" }}>
      <svg role="img" aria-label={`${label} 그래프`} viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxWidth: W }}>
        <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="currentColor" opacity={0.4} />
        <line x1={P} y1={P} x2={P} y2={H - P} stroke="currentColor" opacity={0.4} />
        <text x={4} y={P} fontSize={11}>{hi}</text>
        <text x={4} y={H - P} fontSize={11}>{lo}</text>
        {kind === "line" && <polyline fill="none" stroke="var(--color-primary-strong)" strokeWidth={2} points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />}
        {values.map((v, i) => kind === "bar"
          ? <rect key={i} x={x(i) - bw / 2} y={y(v)} width={bw} height={H - P - y(v)} fill="var(--color-primary-strong)"><title>{`${points[i].sample_code}: ${points[i].value}`}</title></rect>
          : <circle key={i} cx={x(i)} cy={y(v)} r={4} fill="var(--color-primary-strong)"><title>{`${points[i].sample_code}: ${points[i].value}`}</title></circle>)}
        {points.map((p, i) => <text key={p.result_id} x={x(i)} y={H - 8} fontSize={10} textAnchor="middle">{p.sample_code}</text>)}
      </svg>
      <figcaption className="caption">{label} · 결과 {points.length}건(원본 결과 ID 기준)</figcaption>
    </figure>
  );
}
