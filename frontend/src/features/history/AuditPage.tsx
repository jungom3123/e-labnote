import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { listProjects, Project } from "../projects/api";
import { showError } from "../feedback/feedback";
import { PageHead } from "../nav/PageHead";

type Event = { id: string; at: string; actor_name: string | null; action: string; resource_type: string; resource_id: string; reason: string };

/** 업무 감사 조회(읽기 전용). 시스템 전체는 SYSTEM 권한, 프로젝트는 그 프로젝트 권한으로 본다. */
export function AuditPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [scope, setScope] = useState("");
  const [events, setEvents] = useState<Event[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    listProjects().then(setProjects, () => setProjects([]));
  }, []);
  useEffect(() => {
    setError("");
    api.get<{ items: Event[] }>(`/audit-events${scope ? `?project_id=${scope}` : ""}`).then(
      (r) => setEvents(r.items),
      (e) => { setEvents([]); setError(showError(e)); },
    );
  }, [scope]);

  return (
    <main className="page">
      <PageHead title="변경 이력 보기" coach="누가 무엇을 바꿨는지 봅니다." />
      <section className="panel" data-section="감사 범위">
        <h2>감사 범위</h2>
        <label data-coach="볼 범위를 고릅니다.">감사 범위
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">시스템 전체</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
      </section>
      {error && <p role="alert">{error}</p>}
      <section className="panel" data-section="기록">
        <h2>기록</h2>
        <table aria-label="감사 이벤트">
          <thead><tr><th>시각(KST)</th><th>행위자</th><th>동작</th><th>대상</th><th>사유</th></tr></thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td>{new Date(e.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</td>
                <td>{e.actor_name ?? "(로그인 전)"}</td>
                <td>{e.action}</td>
                <td>{e.resource_type}:{e.resource_id.slice(0, 8)}</td>
                <td>{e.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
