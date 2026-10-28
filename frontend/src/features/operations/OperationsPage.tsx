import { useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";

type Status = "OK" | "WARN" | "FAILED" | "UNCHECKED";

type Card = { key: string; title: string; status: Status; message: string; checked_at: string };

type Dashboard = { overall: Status; cards: Card[]; maintenance: boolean; app_version: string };

type Job = { id: string; kind: string; status: string; attempts: number; max_attempts: number; error_code: string; updated_at: string };

type Target = { root: string; free_bytes: number; total_bytes: number };

type BackupJob = { id: string; status: string; location: string; error_code: string; created_at: string; updated_at: string };

type BackupSet = {
  id: string; status: string; location: string; started_at: string; finished_at: string | null; snapshot_at: string | null;
  asset_count: number; missing_count: number; error_code: string;
};

type Backups = { targets: Target[]; last_job: BackupJob | null; sets: BackupSet[] };

const SET_LABEL = new Map(Object.entries({ SUCCESS: "✔ 완료", INCOMPLETE: "▲ 불완전", FAILED: "✖ 실패", RUNNING: "진행 중" }));

const POLL_MS = 5000;

const isRunning = (b: Backups | null) => b?.last_job?.status === "QUEUED" || b?.last_job?.status === "RUNNING";

const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);

const errorText = (cause: unknown) => (cause instanceof ApiError ? [cause.message, ...Object.values(cause.fields)].join(" ") : String(cause));

// 색만으로 구분하지 않도록 기호와 문구를 함께 쓴다
const LABEL: Record<Status, string> = { OK: "✔ 정상", WARN: "▲ 경고", FAILED: "✖ 장애", UNCHECKED: "? 미점검" };

/** 운영 대시보드: 미점검을 정상으로 표시하지 않고, 백업 성공과 복구 시험 성공을 구분한다. 복구 버튼은 없다(승인된 절차로 수행). */
export function OperationsPage() {
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [backups, setBackups] = useState<Backups | null>(null);
  const [target, setTarget] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  async function reload() {
    setError("");

    try {
      setDash(await api.get<Dashboard>("/operations/status"));
      setJobs(await api.get<Job[]>("/operations/jobs"));
      setBackups(await api.get<Backups>("/operations/backups"));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }

  useEffect(() => {
    reload();
  }, []);

  const running = isRunning(backups);

  // 진행 중이면 5초마다 다시 읽고, 끝나면 멈추고 상태 카드를 새로 읽는다. 점검 모드 중 일시 실패는 다음 주기에 다시 시도한다.
  useEffect(() => {
    if (!running) return;

    const timer = setInterval(async () => {
      try {
        const next = await api.get<Backups>("/operations/backups");
        setBackups(next);

        if (!isRunning(next)) void reload();
      } catch {
        // 다음 주기에 다시 읽는다
      }
    }, POLL_MS);

    return () => clearInterval(timer);
  }, [running]);

  async function refreshTargets() {
    setError("");

    try {
      setBackups(await api.get<Backups>("/operations/backups"));
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function startBackup(root: string) {
    setError("");
    setStarting(true);

    try {
      await api.post<void>("/operations/backups", { target: root }, newRequestKey());
    } catch (e) {
      setError(errorText(e));
    }

    // 409(다른 Manager가 이미 시작)여도 다시 읽어 진행 상태를 보여 준다
    await api.get<Backups>("/operations/backups").then(setBackups, () => undefined);
    setStarting(false);
  }

  // worker가 백업 중에 죽으면 작업이 계속 진행 중으로 남으므로 진행 중이어도 끌 수 있어야 한다(확인 후).
  async function maintenanceOff() {
    if (running && !window.confirm("백업이 진행 중일 수 있습니다. 점검 모드를 끌까요?")) return;
    setError("");

    try {
      await api.post("/operations/maintenance", { active: false, reason: "백업 중단 복구" }, newRequestKey());
      await reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!dash) return <main className="page">{error && <p role="alert">{error}</p>}</main>;

  return (
    <main className="page">
      <h1>서버·백업 관리하기</h1>
      <p role="status" aria-label="전체 상태">전체: {LABEL[dash.overall]} · 앱 버전 {dash.app_version}{dash.maintenance && " · 점검 중"}</p>
      <div className="status-grid">
        {dash.cards.map((c) => (
          <section key={c.key} aria-label={c.title} className={`status-card ${c.status}`}>
            <h2 style={{ fontSize: 16, lineHeight: "24px" }}>{c.title}</h2>
            <strong>{LABEL[c.status]}</strong>
            <p>{c.message}</p>
            <small>점검 {new Date(c.checked_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</small>
          </section>
        ))}
      </div>
      {backups && (() => {
        // 서버가 준 저장 위치 문자열을 그대로 되돌려 보낸다(정규화 금지)
        const chosen = backups.targets.some((t) => t.root === target) ? target : (backups.targets[0]?.root ?? "");
        const job = backups.last_job;

        return (
          <section aria-label="백업 실행" className="panel">
            <p>외장 하드를 연결하고 저장 위치를 고른 뒤 ‘백업’을 누르세요. 끝나면 하드를 분리해 보관하세요.</p>
            {backups.targets.length > 0 ? (
              <label>
                저장 위치
                <select value={chosen} onChange={(e) => setTarget(e.target.value)} style={{ display: "block", width: "100%" }}>
                  {backups.targets.map((t) => <option key={t.root} value={t.root}>{t.root} · 여유 {gb(t.free_bytes)} GB</option>)}
                </select>
              </label>
            ) : (
              <p>
                사용할 수 있는 저장 위치가 없습니다. 외장 하드를 연결한 뒤 ‘새로 고침’을 누르세요.{" "}
                <button type="button" onClick={refreshTargets}>새로 고침</button>
              </p>
            )}
            <div>
              <button type="button" className="primary" onClick={() => startBackup(chosen)} disabled={!chosen || running || starting || dash.maintenance}>백업</button>
            </div>
            <p role="status" aria-label="백업 진행 상태" style={{ overflowWrap: "anywhere" }}>
              {running ? `백업 진행 중 · ${job?.location}` : job?.status === "FAILED" ? `마지막 백업 작업 실패 · ${job.error_code}` : ""}
            </p>
            {dash.maintenance && (
              <div><button type="button" onClick={maintenanceOff}>점검 모드 끄기</button></div>
            )}
            <ul aria-label="최근 백업 세트" style={{ overflowWrap: "anywhere" }}>
              {backups.sets.map((b) => (
                <li key={b.id}>
                  {SET_LABEL.get(b.status) ?? b.status} · {new Date(b.snapshot_at ?? b.started_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · {b.location}
                  {b.missing_count > 0 && ` · 누락 ${b.missing_count}건`}{b.error_code && ` · ${b.error_code}`}
                </li>
              ))}
              {backups.sets.length === 0 && <li>백업 세트가 없습니다.</li>}
            </ul>
          </section>
        );
      })()}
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
      <p style={{ maxWidth: "36em" }}>
        백업은 이 화면 또는 <code>ops/backup/backup.sh</code>, 복구 시험은 <code>ops/restore/test_restore.sh</code>와 절차서(<code>ops/runbooks/backup-restore.md</code>)로 수행합니다.
      </p>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
