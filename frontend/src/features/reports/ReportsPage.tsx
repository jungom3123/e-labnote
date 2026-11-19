import { useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { createNote, listReports, ReportRow, REPORTS_CHANGED, resumeReturned } from "../daily-notes/api";
import { useSubmitKey } from "../measurements/api";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { LauncherIcon } from "../home/icons";
import { PageHead } from "../nav/PageHead";

const STATE = new Map(Object.entries({ DRAFT: "작성 중", SUBMITTED: "검토 중", RETURNED: "반려", FINALIZED: "확정" }));

const seoulDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" });

const day = (iso: string) => seoulDay.format(new Date(iso));

/** 보고서 목록(A-56·A-86): 제목·번호·본문 글자, 작성자, 만든 날로 찾는다. 프로젝트로는 거르지 않는다. */
export function ReportsPage({ canWrite }: { canWrite: boolean }) {
  const [q, setQ] = useState("");
  const [authorId, setAuthorId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [mine, setMine] = useState(false);
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [authors, setAuthors] = useState(new Map<string, string>()); // 본 적 있는 작성자(걸러도 선택지가 줄지 않게)
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false); // 목록을 못 읽었으면 "보고서가 없습니다"를 보이지 않는다
  const create = useSubmitKey();
  const [changed, setChanged] = useState(0); // 다른 화면에서 보고서를 지우면 다시 읽는다

  useEffect(() => {
    const bump = () => setChanged((n) => n + 1);

    window.addEventListener(REPORTS_CHANGED, bump);

    return () => window.removeEventListener(REPORTS_CHANGED, bump);
  }, []);

  useEffect(() => {
    let live = true; // 늦게 온 옛 응답이 새 조건의 결과를 덮지 않게

    const t = setTimeout(() => listReports({ mine, q: q.trim(), authorId, dateFrom, dateTo }).then(
      (r) => {
        if (!live) return;
        setRows(r);
        setFailed(false);
        setError("");
        setAuthors((a) => new Map([...a, ...r.map((x): [string, string] => [x.author.id, x.author.display_name])]));
      },
      (e) => { if (live) { setRows([]); setFailed(true); setError(showError(e)); } },
    ), 200);

    return () => { live = false; clearTimeout(t); };
  }, [mine, q, authorId, dateFrom, dateTo, changed]);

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

  const filtered = q.trim() || authorId || dateFrom || dateTo || mine;

  return (
    <main className="page reports">
      <PageHead title="내 보고서" coach="보고서 목록입니다." />
      {canWrite && (
        <div className="fab-dock">
          <LoadingButton className="primary fab" aria-label="새 보고서" data-coach="새 보고서를 시작합니다." data-coach-last onClick={add}><LauncherIcon id="plus" /></LoadingButton>
        </div>
      )}
      <section className="panel" data-section="찾기">
        <h2>찾기</h2>
        <div className="field-row">
        <label data-coach="제목·번호·본문으로 찾습니다.">검색 <input value={q} placeholder="제목·번호·본문" onChange={(e) => setQ(e.target.value)} /></label>
        <label>
          작성자
          <select value={authorId} onChange={(e) => setAuthorId(e.target.value)}>
            <option value="">(전체)</option>
            {[...authors].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>만든 날 시작 <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></label>
        <label>만든 날 끝 <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></label>
        <label className="check-label">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> 내 것만
        </label>
        </div>
      </section>
      {error && <p role="alert">{error}</p>}
      <section className="panel" data-section="보고서 목록">
        <h2>보고서 목록</h2>
      {rows && rows.length === 0 && !error && !failed && <p>{filtered ? "조건에 맞는 보고서가 없습니다." : "보고서가 없습니다. ‘새 보고서’로 시작하세요."}</p>}
      {rows && rows.length > 0 && (
        <table aria-label="보고서 목록">
          <thead>
            <tr><th>번호</th><th>이름</th><th>상태</th><th>작성자</th><th>만든 날</th><th>고친 날</th><th>작업</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.note_id}>
                <td>{r.display_number}</td>
                <td><a href={r.has_my_draft && r.workflow_state === "DRAFT" ? `#/reports/${r.note_id}` : `#/notes/${r.note_id}`}>{r.name}</a></td>
                <td>{STATE.get(r.workflow_state) ?? r.workflow_state}</td>
                <td>{r.author.display_name}</td>
                <td>{r.created_date}</td>
                <td>{day(r.updated_at)}</td>
                <td>
                  {r.has_my_draft && r.workflow_state === "RETURNED" && <button onClick={() => reopen(r.note_id)}>{r.display_number} 다시 작성</button>}
                  {r.has_my_draft && r.workflow_state === "FINALIZED" && <a href={`#/reports/${r.note_id}`}>{r.display_number} 정정</a>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      </section>
    </main>
  );
}
