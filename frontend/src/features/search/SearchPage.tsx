import { FormEvent, useEffect, useState } from "react";
import { api } from "../../api/client";
import { copyLinks, copyNotes, noteUrl } from "../clipboard/copy";
import { listProjects, Project } from "../projects/api";
import { banner, showError, snackbar } from "../feedback/feedback";
import { PageHead } from "../nav/PageHead";
import { Hint } from "../nav/Hint";
import { listReports, type ReportRow } from "../daily-notes/api";

type Item = {
  kind: "NOTE" | "DRAFT" | "ASSET";
  id: string;
  note_id: string | null;
  display_number: string;
  revision_no: number | null;
  is_latest: boolean;
  state: string;
  title: string;
  snippet: string;
  work_date: string | null;
  match: string;
};

type Result = { items: Item[]; total: number; next_cursor: string | null };

const STATE = new Map(Object.entries({ DRAFT: "작성 중", SUBMITTED: "검토 대기", RETURNED: "반려", FINALIZED: "확정", CLEAN: "원본" }));
const MATCH = new Map(Object.entries({ CODE: "번호 일치", PARTIAL_CODE: "번호 일부", TITLE: "제목", TEXT: "본문" }));

/** 통합 검색: 번호 정확 일치 우선. 권한 없는 기록은 결과·개수·자동완성에 나오지 않는다. */
export function SearchPage({ reviewOnly = false }: { reviewOnly?: boolean }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [projectId, setProjectId] = useState("");
  const [history, setHistory] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [suggestions, setSuggestions] = useState<{ label: string }[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<ReportRow[] | null>(null);

  useEffect(() => {
    listProjects().then(setProjects, () => setProjects([]));
    // 검색 전 시작점(A-196): 기존 목록 API로 최근에 바뀐 보고서 5개
    listReports({ mine: false, q: "", authorId: "", dateFrom: "", dateTo: "" }).then((rows) => setRecent([...rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5)), () => setRecent([]));
  }, []);
  useEffect(() => {
    if (q.trim().length < 2) return setSuggestions([]);
    const t = setTimeout(() => api.get<{ label: string }[]>(`/search/suggest?q=${encodeURIComponent(q)}`).then(setSuggestions, () => setSuggestions([])), 250);

    return () => clearTimeout(t);
  }, [q]);

  async function run(e?: FormEvent) {
    e?.preventDefault();
    setError("");
    const params = new URLSearchParams({ q });

    if (projectId) params.set("project_id", projectId);

    if (history) params.set("include_history", "1");

    try {
      setResult(await api.get<Result>(`/search?${params}`));
    } catch (err) {
      setError(showError(err));
    }
  }

  return (
    <div className="page">
      <PageHead title="보고서 찾기" coach="보고서를 찾는 화면이에요." />
      <section className="panel">
      <form onSubmit={run} className="field-row">
        <div className="field">
          <span className="label-row"><label htmlFor="search-q" data-coach="찾을 말을 쓰고 Enter를 누르세요.">검색어</label><Hint kind="info" text="번호·제목·본문으로 찾아요." /></span>
          <input id="search-q" value={q} onChange={(e) => setQ(e.target.value)} list="search-suggest" />
        </div>
        <datalist id="search-suggest">{suggestions.map((s) => <option key={s.label} value={s.label.split(" · ")[0]}>{s.label}</option>)}</datalist>
        <label>프로젝트
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">전체</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <label className="check-label"><input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} /> 과거 버전 포함</label>
        <button type="submit" className="primary">검색</button>
      </form>
      </section>
      {error && <p role="alert">{error}</p>}
      {!result && !!recent?.length && (
        <section aria-labelledby="search-recent" className="panel">
          <h2 id="search-recent">최근 보고서</h2>
          <ul className="recent-list">
            {recent.map((r) => (
              <li key={r.note_id}>
                <a href={r.has_my_draft && r.workflow_state === "DRAFT" ? `#/reports/${r.note_id}` : `#/notes/${r.note_id}`}>{r.name}<small>{r.display_number}</small></a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {result && (
        <section aria-label="검색 결과" className="panel">
          <h2>검색 결과</h2>
          <p role="status">총 {result.total}건</p>
          <LinkCopyBar items={result.items} picked={picked} reviewOnly={reviewOnly} />
          <ol>
            {result.items.map((i) => (
              <li key={i.id}>
                {i.note_id && (
                  <input type="checkbox" aria-label={`${i.display_number} 링크 선택`} checked={picked.has(i.note_id)}
                    onChange={(e) => {
                      const n = new Set(picked);

                      if (e.target.checked) n.add(i.note_id!); else n.delete(i.note_id!);
                      setPicked(n);
                    }} />
                )}{" "}
                {i.note_id ? <a href={`#/notes/${i.note_id}`}>{i.display_number}{i.revision_no ? ` v${i.revision_no}` : ""} · {i.title}</a> : <span>원본: {i.title}</span>}
                {" "}[{STATE.get(i.state) ?? i.state}{!i.is_latest && " · 과거 버전"} · {MATCH.get(i.match)}]{i.work_date && ` · ${i.work_date}`}
                <div className="snippet">{i.snippet}</div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

// 여러 노트의 링크를 한 번에 복사한다(모바일 포함). 링크는 접근권한을 주지 않는다.
function LinkCopyBar({ items, picked, reviewOnly }: { items: Item[]; picked: Set<string>; reviewOnly: boolean }) {
  const [fail, setFail] = useState("");
  const ids = [...new Set(items.filter((i) => i.note_id && picked.has(i.note_id)).map((i) => i.note_id!))];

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
