import { useEffect, useRef, useState } from "react";
import { Hint } from "../nav/Hint";
import { api, newRequestKey } from "../../api/client";
import { Bars, Meter, Sparkline, type Level } from "./charts";
import { useTab } from "../workspace/Workspace";
import { showError } from "../feedback/feedback";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { LoadingButton } from "../feedback/LoadingButton";
import { Bone, Skeleton, SkeletonCard, SkeletonField, SkeletonLines } from "../feedback/Skeleton";
import { LauncherIcon } from "../home/icons";
import { IconButton } from "../nav/IconButton";
import { PageHead } from "../nav/PageHead";
import { seoulDateTime } from "../dates/seoul";

type Status = Level;

type Volume = { name: string; path: string; used_bytes: number; total_bytes: number; used_ratio: number };

// 카드마다 일부만 온다. null은 "측정 대상 없음"이지 0이 아니다.
type Metrics = Partial<{
  query_ms: number; samples: number;
  write_ms: number; read_ms: number;
  queued: number; running: number; retry_wait: number; failed: number;
  oldest_waiting_seconds: number | null; heartbeat_age_seconds: number | null;
  volumes: Volume[]; volume: { notes: number; asset_versions: number; asset_bytes: number };
  hours_since_valid: number | null; rpo_hours: number; last_duration_seconds: number | null; last_asset_count: number | null;
  days_since: number | null; cycle_days: number; duration_seconds: number | null;
}>;

type Card = {
  key: string; title: string; status: Status; message: string; checked_at: string;
  detail?: Partial<{ quarantined_files: number; scan_failed_files: number; permission_changes_7d: number; scan_engine: string }>;
  metrics?: Metrics;
};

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

const REFRESH_MS = 30_000;

const MAX_SAMPLES = 20;

const HELP = new Map(Object.entries({
  db: "서버가 DB에 가장 단순한 질문을 던져 답을 받기까지 걸린 시간. 작을수록 좋아요.",
  storage: "원본 파일을 보관하는 폴더에 작은 파일을 쓰고 읽는 데 걸린 시간.",
  worker: "서버가 뒤에서 처리하는 일(파일 검사·백업)의 줄. 기다리는 일이 오래 쌓이면 경고해요.",
  capacity: "디스크가 얼마나 찼는지. 85%를 넘으면 백업·업로드가 실패할 수 있어요.",
  backup: "마지막으로 성공한 백업 이후 지난 시간. 24시간(하루) 안에 다시 백업해야 해요.",
  restore_drill: "백업으로 실제 복구가 되는지 시험한 뒤 지난 날짜. 분기(90일)에 한 번은 해야 해요.",
  security: "격리된 파일·검사 실패 파일·최근 7일 권한 변경 건수. 0이 정상이에요.",
  clock: "서버 시계는 외부 시점인증이 아니에요. 참고용이에요.",
}));

const VOLUME_NAME = new Map(Object.entries({ assets: "원본 파일", db: "DB 파일", backup: "백업 폴더" }));

const BADGE: Record<Status, string> = { OK: "badge ok", WARN: "badge warn", FAILED: "badge danger", UNCHECKED: "badge" };

const SET_LEVEL = new Map<string, Status>([["SUCCESS", "OK"], ["INCOMPLETE", "WARN"]]);

const ms = (v: number) => (v < 0.1 ? "0.1 ms 미만" : `${v} ms`);

const seconds = (b: BackupSet) => (b.finished_at ? Math.max(0, Math.round((Date.parse(b.finished_at) - Date.parse(b.started_at)) / 1000)) : 0);


function Row({ items }: { items: [string, number][] }) {
  return (
    <div className="metric-grid">
      {items.map(([k, v]) => <span key={k}>{k} <strong>{v}</strong></span>)}
    </div>
  );
}

/** 카드별 숫자·막대. metrics가 없어도(아직 서버가 안 보내도) 깨지지 않는다. */
function CardMetrics({ c, samples }: { c: Card; samples: number[] }) {
  const m = c.metrics;

  if (c.key === "security") {
    const d = c.detail ?? {};
    const counts: [string, number | undefined][] = [["격리 파일", d.quarantined_files], ["검사 실패 파일", d.scan_failed_files], ["권한 변경(7일)", d.permission_changes_7d]];

    return (
      <>
        <Row items={counts.flatMap(([k, v]) => (v == null ? [] : [[k, v]]))} />
        {d.scan_engine && <small>검사 엔진 {d.scan_engine}</small>}
      </>
    );
  }

  if (c.key === "backup" || c.key === "restore_drill") {
    // 세트·시험 기록이 없으면 서버가 metrics를 생략한다
    const isBackup = c.key === "backup";
    const value = isBackup ? m?.hours_since_valid : m?.days_since;

    if (value == null) return null; // 기록이 없다는 말은 카드 문장이 한다
    const unit = isBackup ? "시간" : "일";
    const max = (isBackup ? m?.rpo_hours : m?.cycle_days) ?? (isBackup ? 24 : 90);

    return (
      <>
        <Meter value={value} max={max} status={c.status} label={`${isBackup ? "마지막 백업 후" : "복구 시험 후"} ${value}${unit} / ${max}${unit}`} />
        {isBackup && m?.last_duration_seconds != null && <small>소요 {m.last_duration_seconds}초 · 파일 {m.last_asset_count ?? 0}개</small>}
        {!isBackup && m?.duration_seconds != null && <small>소요 {m.duration_seconds}초</small>}
      </>
    );
  }

  if (!m) return null;

  if (c.key === "db" && m.query_ms != null) {
    return (
      <>
        <div className="metric-value">{ms(m.query_ms)}</div>
        <small>{m.samples ?? 5}회 중앙값</small>
        {samples.length >= 2 && (
          <>
            <Sparkline values={samples} unit=" ms" name="DB 응답 시간 추세" />
            <small>이 화면을 연 뒤의 기록</small>
          </>
        )}
      </>
    );
  }

  if (c.key === "storage" && m.write_ms != null) {
    return <p>쓰기 <strong>{ms(m.write_ms)}</strong> · 읽기 <strong>{ms(m.read_ms ?? 0)}</strong></p>;
  }

  if (c.key === "worker") {
    const wait = m.oldest_waiting_seconds;
    const beat = m.heartbeat_age_seconds;

    return (
      <>
        <Row items={[["대기", m.queued ?? 0], ["실행 중", m.running ?? 0], ["재시도 대기", m.retry_wait ?? 0], ["실패", m.failed ?? 0]]} />
        <small>{wait == null ? "기다리는 작업 없음" : `가장 오래 기다린 작업 ${Math.floor(wait / 60)}분`}</small>
        <small>{beat == null ? "처리기 응답 기록 없음" : `처리기 마지막 응답 ${beat}초 전`}</small>
      </>
    );
  }

  if (c.key === "capacity") {
    const v = m.volume;

    return (
      <>
        {m.volumes?.map((x) => {
          const pct = Math.round(x.used_ratio * 100);

          return (
            <div key={x.name} className="stack">
              <Meter value={x.used_bytes} max={x.total_bytes} status={1 - x.used_ratio < 0.15 ? "WARN" : "OK"} label={`${VOLUME_NAME.get(x.name) ?? x.name}: 사용 ${gb(x.used_bytes)} GB / ${gb(x.total_bytes)} GB (${pct}%)`} />
              <small className="wrap-any">{x.path}</small>
            </div>
          );
        })}
        {v && <p>보고서 <strong>{v.notes}</strong> · 원본 파일 <strong>{v.asset_versions}개</strong> · <strong>{gb(v.asset_bytes)} GB</strong></p>}
      </>
    );
  }

  return null;
}

/** 카드마다 따로 쓰지 않고 맨 위에 한 번 보이는 점검 시각(가장 늦은 것). */
const lastChecked = (cards: Card[]) => cards.reduce((a, c) => (c.checked_at > a ? c.checked_at : a), "");

const isRunning = (b: Backups | null) => b?.last_job?.status === "QUEUED" || b?.last_job?.status === "RUNNING";

const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);

const errorText = showError;

// 색만으로 구분하지 않도록 기호와 문구를 함께 쓴다
const LABEL: Record<Status, string> = { OK: "✔ 정상", WARN: "▲ 경고", FAILED: "✖ 장애", UNCHECKED: "? 미점검" };

/** 운영 대시보드: 미점검을 정상으로 표시하지 않고, 백업 성공과 복구 시험 성공을 구분한다. 복구 버튼은 없다(승인된 절차로 수행). */
export function OperationsPage() {
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobsLoaded, setJobsLoaded] = useState(false); // 작업 목록 첫 응답(성공·실패)이 왔는가
  const [backups, setBackups] = useState<Backups | null>(null);
  const [target, setTarget] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [dbSamples, setDbSamples] = useState<number[]>([]);
  const [askOff, setAskOff] = useState(false);
  const statusSeq = useRef(0);

  async function loadStatus() {
    const mine = ++statusSeq.current;
    const next = await api.get<Dashboard>("/operations/status");

    // 늦게 도착한 이전 요청이 백업 직후의 새 상태를 덮지 않게 마지막 요청 결과만 쓴다
    if (mine !== statusSeq.current) return;

    const q = next.cards.find((c) => c.key === "db")?.metrics?.query_ms;

    setDash(next);

    if (q != null) setDbSamples((s) => [...s, q].slice(-MAX_SAMPLES));
  }

  async function reload() {
    setError("");

    try {
      await loadStatus();
      setJobs(await api.get<Job[]>("/operations/jobs"));
      setJobsLoaded(true);
      setBackups(await api.get<Backups>("/operations/backups"));
    } catch (e) {
      setError(showError(e));
      setJobsLoaded(true);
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

  // 화면이 보이는 동안 30초마다 상태 카드만 다시 읽는다(DB 응답 시간 추세용). 실패는 다음 주기에 다시 시도한다.
  const visible = useTab()?.visible ?? true; // 숨은 탭에서는 멈춘다(A-98)

  useEffect(() => {
    if (!visible) return;

    const refresh = () => {
      if (document.visibilityState === "visible") loadStatus().catch(() => undefined);
    };

    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [visible]);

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
    setError("");

    try {
      await api.post("/operations/maintenance", { active: false, reason: "백업 중단 복구" }, newRequestKey());
      await reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  const head = <PageHead title="서버·백업" coach="서버 상태와 백업을 관리해요."><a className="button" href="#/overview">전체 보기</a></PageHead>;

  if (!dash && error) return <div className="page"><p role="alert">{error}</p></div>;

  if (!dash) {
    return (
      <div className="page">
        {head}
        <Skeleton>
          <Bone />
          <Bone kind="label" />
          <section className="panel">
            <h2>상태</h2>
            <div className="status-grid">{Array.from({ length: 4 }, (_, i) => <SkeletonCard key={i} frame="status-card" />)}</div>
          </section>
        </Skeleton>
      </div>
    );
  }

  return (
    <div className="page">
      {head}
      {/* 맨 위 요약 띠(A-211): 전체 상태 + 상태별 수 + 문제 칸 이름. 문제가 있으면 경고 띠 */}
      {(() => {
        const bad = dash.cards.filter((c) => c.status !== "OK");
        const count = (s: Status) => dash.cards.filter((c) => c.status === s).length;
        const parts = (["OK", "WARN", "FAILED", "UNCHECKED"] as const).flatMap((s) => (count(s) ? [`${LABEL[s]} ${count(s)}`] : []));

        return (
          <p role="status" aria-label="전체 상태" className={`notice ops-summary ${dash.overall === "OK" ? "info" : dash.overall === "FAILED" ? "danger" : "warn"}`}>
            <strong>전체: {LABEL[dash.overall]}{bad.length > 0 && ` · 주의 ${bad.length}건`}</strong> · {parts.join(" · ")}
            {bad.length > 0 && <> — {bad.map((c) => c.title).join(", ")}</>}
            <br /><small>앱 버전 {dash.app_version} · 점검 {seoulDateTime(lastChecked(dash.cards))}{dash.maintenance && " · 점검 중"}</small>
          </p>
        );
      })()}
      <section className="panel">
        <h2>상태</h2>
        <div className="status-grid">
        {dash.cards.map((c) => (
          <section key={c.key} aria-label={c.title} className={c.status === "OK" ? "status-card" : `status-card attention ${c.status.toLowerCase()}`}>
            <h3>{c.title} <Hint kind="info" text={HELP.get(c.key) ?? ""} /></h3>
            <span className={BADGE[c.status]}>{LABEL[c.status]}</span>
            {c.status !== "OK" && <p>{c.message}</p>}
            <CardMetrics c={c} samples={dbSamples} />
          </section>
        ))}
        </div>
      </section>
      {!backups && !error && (
        <section aria-label="백업 실행" className="panel">
          <h2>백업 실행</h2>
          <Skeleton><SkeletonField /><SkeletonLines /></Skeleton>
        </section>
      )}
      {backups && (() => {
        // 서버가 준 저장 위치 문자열을 그대로 되돌려 보낸다(정규화 금지)
        const chosen = backups.targets.some((t) => t.root === target) ? target : (backups.targets[0]?.root ?? "");
        const job = backups.last_job;

        return (
          <section aria-label="백업 실행" className="panel">
            <h2>백업 실행 <Hint kind="help" text="외장 하드를 연결하고 저장 위치를 고른 뒤 ‘백업’을 누르세요. 끝나면 하드를 분리해 보관하세요." /></h2>
            {backups.sets.length > 0 && (
              <>
                <h3>최근 백업 소요 시간</h3>
                <Bars
                  name="최근 백업 소요 시간"
                  unit="초"
                  items={backups.sets.slice(0, 10).reverse().map((b) => ({ label: seoulDateTime(b.snapshot_at ?? b.started_at), value: seconds(b), status: SET_LEVEL.get(b.status) ?? "UNCHECKED" }))}
                />
              </>
            )}
            {backups.targets.length > 0 ? (
              <label>
                저장 위치
                <select className="wide" value={chosen} onChange={(e) => setTarget(e.target.value)}>
                  {backups.targets.map((t) => <option key={t.root} value={t.root}>{t.root} · 여유 {gb(t.free_bytes)} GB</option>)}
                </select>
              </label>
            ) : (
              <p>
                사용할 수 있는 저장 위치가 없어요. 외장 하드를 연결한 뒤 ‘새로 고침’을 누르세요.{" "}
                <IconButton label="새로 고침" icon={<LauncherIcon id="refresh" />} onClick={refreshTargets} />
              </p>
            )}
            <div>
              <LoadingButton type="button" className="primary" onClick={() => startBackup(chosen)} disabled={!chosen || running || starting || dash.maintenance}>백업</LoadingButton>
            </div>
            <p role="status" aria-label="백업 진행 상태" className="wrap-any">
              {running ? `백업 진행 중 · ${job?.location}` : job?.status === "FAILED" ? `마지막 백업 작업 실패 · ${job.error_code}` : ""}
            </p>
            {dash.maintenance && (
              <div><button type="button" onClick={() => (running ? setAskOff(true) : maintenanceOff())}>점검 모드 끄기</button></div>
            )}
            <ul aria-label="최근 백업 세트" className="wrap-any">
              {backups.sets.map((b) => (
                <li key={b.id}>
                  {SET_LABEL.get(b.status) ?? b.status} · {seoulDateTime(b.snapshot_at ?? b.started_at)} · {b.location}
                  {b.missing_count > 0 && ` · 누락 ${b.missing_count}건`}{b.error_code && ` · ${b.error_code}`}
                </li>
              ))}
            </ul>
            {askOff && (
              <ConfirmDialog title="점검 모드를 끌까요?" detail="백업이 진행 중일 수 있어요." confirmLabel="점검 모드 끄기"
                onConfirm={maintenanceOff} onClose={() => setAskOff(false)} />
            )}
          </section>
        );
      })()}
      <section aria-label="작업 목록" className="panel">
        <h2>대기·실패 작업</h2>
        {!jobsLoaded && <Skeleton><SkeletonLines /></Skeleton>}
        {jobsLoaded && jobs.length === 0 && <p>없어요.</p>}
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
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
