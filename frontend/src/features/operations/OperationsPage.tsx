import { useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";

type Status = "OK" | "WARN" | "FAILED" | "UNCHECKED";
type Card = { key: string; title: string; status: Status; message: string; checked_at: string; detail: Record<string, unknown> };
type Dashboard = { overall: Status; cards: Card[]; maintenance: boolean; app_version: string };
type Job = { id: string; kind: string; status: string; attempts: number; max_attempts: number; error_code: string; updated_at: string };

// 색만으로 구분하지 않도록 기호와 문구를 함께 쓴다
const LABEL: Record<Status, string> = { OK: "✔ 정상", WARN: "▲ 경고", FAILED: "✖ 장애", UNCHECKED: "? 미점검" };
const COLOR: Record<Status, string> = { OK: "#e6f4ea", WARN: "#fff4e5", FAILED: "#fdecea", UNCHECKED: "#f1f3f4" };

/** 운영 대시보드: 미점검을 정상으로 표시하지 않고, 백업 성공과 복구 시험 성공을 구분한다. 복구 버튼은 없다(승인된 절차로 수행). */
export function OperationsPage() {
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState("");

  async function reload() {
    setError("");
    try {
      setDash(await api.get<Dashboard>("/operations/status"));
      setJobs(await api.get<Job[]>("/operations/jobs"));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }
  useEffect(() => {
    reload();
  }, []);

  if (!dash) return <main style={{ padding: 16 }}>{error && <p role="alert">{error}</p>}</main>;
  return (
    <main style={{ padding: 16, display: "grid", gap: 12 }}>
      <h1>운영 대시보드</h1>
      <p role="status" aria-label="전체 상태">전체: {LABEL[dash.overall]} · 앱 버전 {dash.app_version}{dash.maintenance && " · 점검 중"}</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 8 }}>
        {dash.cards.map((c) => (
          <section key={c.key} aria-label={c.title} style={{ background: COLOR[c.status], borderRadius: 8, padding: 10 }}>
            <h2 style={{ margin: 0, fontSize: 15 }}>{c.title}</h2>
            <strong>{LABEL[c.status]}</strong>
            <p style={{ margin: "4px 0" }}>{c.message}</p>
            <small>점검 {new Date(c.checked_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</small>
          </section>
        ))}
      </div>
      <section aria-label="작업 목록">
        <h2 style={{ fontSize: 16 }}>대기·실패 작업</h2>
        {jobs.length === 0 && <p>대기·실패 작업이 없습니다.</p>}
        <ul>
          {jobs.map((j) => (
            <li key={j.id}>
              {j.kind} · {j.status} · 시도 {j.attempts}/{j.max_attempts}{j.error_code && ` · ${j.error_code}`}
              {j.status === "FAILED" && (
                <button onClick={() => api.post(`/operations/jobs/${j.id}/retry`, {}, newRequestKey()).then(reload)}>다시 시도</button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <p style={{ fontSize: 13 }}>
        백업은 <code>ops/backup/backup.sh</code>, 복구 시험은 <code>ops/restore/test_restore.sh</code>와 절차서(<code>ops/runbooks/backup-restore.md</code>)로 수행합니다.
      </p>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
