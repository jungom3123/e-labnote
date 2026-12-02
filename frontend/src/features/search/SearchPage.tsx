import { useState } from "react";
import { copyLinks, copyNotes, noteUrl } from "../clipboard/copy";
import { banner, showError, snackbar } from "../feedback/feedback";
import { PageHead } from "../nav/PageHead";
import { seoulDay } from "../dates/seoul";
import { useFirstRender } from "../feedback/useFirstRender";
import { SkeletonRows } from "../feedback/Skeleton";
import { BADGE, ReportFilters, shortName, STATE, useReportList } from "../reports/ReportsPage";

// 작성 중인 보고서는 보이지 않으므로 고를 상태에서도 뺀다
const STATES = [...STATE].filter(([v]) => v !== "DRAFT");

/** 보고서 찾기(T56): 내 보고서와 같은 조건·표. 한 번이라도 제출한 보고서만 보이고, 고른 보고서의 링크·글·그림을 복사한다. */
export function SearchPage({ reviewOnly = false }: { reviewOnly?: boolean }) {
  const list = useReportList();
  const { failed, filtered } = list;
  const rows = list.rows?.filter((r) => r.revision_no !== null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const first = useFirstRender(!!rows?.length);

  return (
    <div className="page">
      <PageHead title="보고서 찾기" coach="보고서를 찾는 화면이에요." />
      <ReportFilters list={list} states={STATES} />
      {failed && <p role="alert">{failed}</p>}
      <section className="panel">
        <h2>보고서</h2>
        {!rows && (
          <>
            <LinkCopyBar ids={[]} reviewOnly={reviewOnly} />
            <div className="scroll-x">
              <table className="data" aria-label="보고서">
                <thead>
                  <tr><th><span className="sr-only">고르기</span></th><th className="fill">이름</th><th>상태</th><th>작성자</th><th>만든 날</th><th>제출한 날</th></tr>
                </thead>
                <SkeletonRows cols={6} />
              </table>
            </div>
          </>
        )}
        {rows && rows.length === 0 && !failed && <p>{filtered ? "조건에 맞는 보고서가 없어요." : "제출된 보고서가 없어요."}</p>}
        {rows && rows.length > 0 && (
          <>
            <LinkCopyBar ids={rows.map((r) => r.note_id).filter((id) => picked.has(id))} reviewOnly={reviewOnly} />
            <div className="scroll-x">
            <table className="data" aria-label="보고서">
              <thead>
                <tr><th><span className="sr-only">고르기</span></th><th className="fill">이름</th><th>상태</th><th>작성자</th><th>만든 날</th><th>제출한 날</th></tr>
              </thead>
              <tbody className={first ? "stagger-in" : undefined}>
                {rows.map((r) => (
                  <tr key={r.note_id}>
                    <td>
                      <input type="checkbox" aria-label={`${r.display_number} 링크 선택`} checked={picked.has(r.note_id)}
                        onChange={(e) => {
                          const n = new Set(picked);

                          if (e.target.checked) n.add(r.note_id); else n.delete(r.note_id);
                          setPicked(n);
                        }} />
                    </td>
                    <td className="fill name-cell">
                      <a href={`#/notes/${r.note_id}`}>{shortName(r.name)}</a>
                      <small>{r.display_number}</small>
                    </td>
                    <td><span className={`badge ${BADGE.get(r.workflow_state) ?? ""}`.trim()}>{STATE.get(r.workflow_state) ?? r.workflow_state}</span></td>
                    <td>{r.author.display_name}</td>
                    <td>{r.created_date}</td>
                    <td>{r.submitted_at && seoulDay(r.submitted_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// 여러 노트의 링크를 한 번에 복사한다(모바일 포함). 링크는 접근권한을 주지 않는다.
function LinkCopyBar({ ids, reviewOnly }: { ids: string[]; reviewOnly: boolean }) {
  const [fail, setFail] = useState("");

  return (
    <div className="actions">
      <div className="group">
      <button disabled={!ids.length} onClick={() => copyLinks(ids.map((id) => noteUrl(id))).then(() => snackbar(`보고서 ${ids.length}개 링크를 복사했어요.`), () => banner("복사하지 못했어요."))}>
        선택한 보고서 링크 복사
      </button>
      {!reviewOnly && (["TEXT", "IMAGE"] as const).map((f) => (
        <button key={f} disabled={!ids.length || ids.length > 20} title={ids.length > 20 ? "한 번에 20개까지 복사할 수 있어요." : undefined}
          onClick={() => { setFail(""); copyNotes(ids, f).then((r) => snackbar(`보고서 ${r.copied}개를 복사했어요${r.skipped ? `(볼 수 없는 ${r.skipped}개 제외)` : ""}.`), (e) => setFail(showError(e))); }}>
          {f === "TEXT" ? "텍스트 복사" : "이미지 복사"}
        </button>
      ))}
      </div>
      {fail && <span role="alert">{fail}</span>}
    </div>
  );
}
