import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { createNote, listReports, ReportRow, REPORTS_CHANGED, resumeReturned } from "../daily-notes/api";
import { useSubmitKey } from "../measurements/api";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { LauncherIcon } from "../home/icons";
import { PageHead } from "../nav/PageHead";
import { seoulDay } from "../dates/seoul";
import { useFirstRender } from "../feedback/useFirstRender";
import { SkeletonRows } from "../feedback/Skeleton";

export const STATE = new Map(Object.entries({ DRAFT: "작성 중", SUBMITTED: "제출", FINALIZED: "승인", RETURNED: "반려" })); // 반려는 예외라 남긴다(T56)

/** 상태 배지 색(A-201): 작성 중 회색 면, 제출 정보, 반려 위험, 승인 성공. 글자가 늘 상태를 말한다 */
export const BADGE = new Map(Object.entries({ SUBMITTED: "info", RETURNED: "danger", FINALIZED: "ok" }));

/** 첫 판(_V1)은 이름에 붙이지 않는다(V2부터만 보인다) */
export const shortName = (name: string) => name.replace(/_V1$/, "");

export type ReportFilter = { q: string; authorId: string; state: string; dateFrom: string; dateTo: string };

const NO_FILTER: ReportFilter = { q: "", authorId: "", state: "", dateFrom: "", dateTo: "" };

/**
 * 보고서 목록 읽기(내 보고서·보고서 찾기, T56): 조건이 바뀌면 잠깐 뒤 다시 읽는다. 상태는 받은 목록에서 거른다.
 * failed는 목록을 못 읽은 이유. 화면의 버튼 오류와 따로 둬서, 늦게 온 목록 응답이 방금 뜬 버튼 오류를 지우지 않게 한다
 */
export function useReportList() {
  const [filter, setFilter] = useState(NO_FILTER);
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [authors, setAuthors] = useState(new Map<string, string>()); // 본 적 있는 작성자(걸러도 선택지가 줄지 않게)
  const [failed, setFailed] = useState("");
  const [changed, setChanged] = useState(0); // 다른 화면에서 보고서를 지우면 다시 읽는다
  const { q, authorId, state, dateFrom, dateTo } = filter;

  useEffect(() => {
    const bump = () => setChanged((n) => n + 1);

    window.addEventListener(REPORTS_CHANGED, bump);

    return () => window.removeEventListener(REPORTS_CHANGED, bump);
  }, []);

  useEffect(() => {
    let live = true; // 늦게 온 옛 응답이 새 조건의 결과를 덮지 않게

    const t = setTimeout(() => listReports({ mine: false, q: q.trim(), authorId, dateFrom, dateTo }).then(
      (r) => {
        if (!live) return;
        setRows(r);
        setFailed("");
        setAuthors((a) => new Map([...a, ...r.map((x): [string, string] => [x.author.id, x.author.display_name])]));
      },
      (e) => { if (live) { setRows([]); setFailed(showError(e)); } },
    ), 200);

    return () => { live = false; clearTimeout(t); };
  }, [q, authorId, dateFrom, dateTo, changed]);

  return { filter, setFilter, rows: rows && (state ? rows.filter((r) => r.workflow_state === state) : rows), authors, failed, filtered: !!(q.trim() || authorId || state || dateFrom || dateTo) };
}

/** 검색어·작성자·상태·만든 날 칸(내 보고서·보고서 찾기가 같이 쓴다). states는 고를 수 있는 상태 */
export function ReportFilters({ list, states }: { list: ReturnType<typeof useReportList>; states: [string, string][] }) {
  const { filter: f, setFilter, authors } = list;
  const set = (p: Partial<ReportFilter>) => setFilter({ ...f, ...p });

  return (
    <section className="panel">
      <div className="field-row">
      <label data-coach="제목·번호·본문으로 찾아요.">검색어 <input value={f.q} placeholder="제목·번호·본문" onChange={(e) => set({ q: e.target.value })} /></label>
      <label>
        작성자
        <select value={f.authorId} onChange={(e) => set({ authorId: e.target.value })}>
          <option value="">(전체)</option>
          {[...authors].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label>
        상태
        <select value={f.state} onChange={(e) => set({ state: e.target.value })}>
          <option value="">전체</option>
          {states.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
      </label>
      {/* 날짜 범위는 보이는 이름 없이 `~`로 잇는다. 이름은 낭독기용 aria-label로만 */}
      <div role="group" aria-label="만든 날" className="date-range">
        <input type="date" aria-label="만든 날 시작" value={f.dateFrom} onChange={(e) => set({ dateFrom: e.target.value })} />
        <span aria-hidden="true">~</span>
        <input type="date" aria-label="만든 날 끝" value={f.dateTo} onChange={(e) => set({ dateTo: e.target.value })} />
      </div>
      </div>
    </section>
  );
}

/** 보고서 목록(A-56·A-86): 제목·번호·본문 글자, 작성자, 상태, 만든 날로 찾는다. 프로젝트로는 거르지 않는다. */
export function ReportsPage({ canWrite }: { canWrite: boolean }) {
  const list = useReportList();
  const { rows: shown, failed, filtered } = list;
  const [error, setError] = useState("");
  const create = useSubmitKey();

  async function add() {
    setError("");

    try {
      const res = await createNote(create.keyFor("new"));
      create.done();
      location.hash = `#/reports/${res.note_id}`;
    } catch (e) {

      // 서버가 답한 실패는 새 요청으로, 응답을 못 받은 실패는 같은 키로 다시 보낸다
      if (e instanceof ApiError) create.done();
      setError(showError(e));
    }
  }

  async function reopen(noteId: string) {
    try {
      await resumeReturned(noteId);
      location.hash = `#/reports/${noteId}`;
    } catch (e) {
      setError(showError(e));
    }
  }

  const first = useFirstRender(!!shown?.length); // 목록 첫 등장만 순서대로(A-213)
  const reopenable = (r: ReportRow) => r.has_my_draft && (r.workflow_state === "RETURNED" || r.workflow_state === "FINALIZED");
  const hasActions = !!shown?.some(reopenable); // 버튼이 하나도 없으면 빈 `작업` 열을 두지 않는다

  return (
    <div className="page reports">
      <PageHead title="내 보고서" coach="보고서 목록이에요.">
        {/* 넓은 칸은 제목 줄 주요 버튼, 좁은 칸(767px 이하)은 오른쪽 아래 FAB(A-202). 둘 중 하나만 그려진다(CSS 컨테이너 쿼리) */}
        {canWrite && <LoadingButton className="primary head-new" data-coach="새 보고서를 시작해요." data-coach-last onClick={add}>새 보고서</LoadingButton>}
      </PageHead>
      {canWrite && (
        <div className="fab-dock">
          <LoadingButton className="primary fab" aria-label="새 보고서" data-coach="새 보고서를 시작해요." data-coach-last onClick={add}><LauncherIcon id="plus" /></LoadingButton>
        </div>
      )}
      <ReportFilters list={list} states={[...STATE]} />
      {failed && <p role="alert">{failed}</p>}
      {error && <p role="alert">{error}</p>}
      <section className="panel">
        <h2>보고서</h2>
      {!shown && (
        <div className="scroll-x">
        <table className="data" aria-label="보고서">
          <thead>
            <tr><th className="fill">이름</th><th>상태</th><th>작성자</th><th>만든 날</th><th>고친 날</th></tr>
          </thead>
          <SkeletonRows cols={5} />
        </table>
        </div>
      )}
      {shown && shown.length === 0 && !error && !failed && <p>{filtered ? "조건에 맞는 보고서가 없어요." : "보고서가 없어요. ‘새 보고서’로 시작하세요."}</p>}
      {shown && shown.length > 0 && (
        <div className="scroll-x">
        <table className="data" aria-label="보고서">
          <thead>
            <tr><th className="fill">이름</th><th>상태</th><th>작성자</th><th>만든 날</th><th>고친 날</th>{hasActions && <th>작업</th>}</tr>
          </thead>
          <tbody className={first ? "stagger-in" : undefined}>
            {shown.map((r) => (
              <tr key={r.note_id}>
                <td className="fill name-cell">
                  <a href={r.has_my_draft && r.workflow_state === "DRAFT" ? `#/reports/${r.note_id}` : `#/notes/${r.note_id}`}>{shortName(r.name)}</a>
                  <small>{r.display_number}</small>
                </td>
                <td><span className={`badge ${BADGE.get(r.workflow_state) ?? ""}`.trim()}>{STATE.get(r.workflow_state) ?? r.workflow_state}</span></td>
                <td>{r.author.display_name}</td>
                <td>{r.created_date}</td>
                <td>{seoulDay(r.updated_at)}</td>
                {hasActions && <td className="row-act">
                  {r.has_my_draft && r.workflow_state === "RETURNED" && <button onClick={() => reopen(r.note_id)}>{r.display_number} 다시 작성</button>}
                  {r.has_my_draft && r.workflow_state === "FINALIZED" && <a href={`#/reports/${r.note_id}`}>{r.display_number} 정정</a>}
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      </section>
    </div>
  );
}
