import { Fragment, useEffect, useState } from "react";
import { api } from "../../api/client";
import { listProjects, Project } from "../projects/api";
import { showError } from "../feedback/feedback";
import { SkeletonRows } from "../feedback/Skeleton";
import { PageHead } from "../nav/PageHead";
import { seoulDay, seoulTime } from "../dates/seoul";
import { actionLabel, targetLabel } from "./auditLabels";

type Event = { id: string; at: string; actor_name: string | null; action: string; resource_type: string; resource_id: string; resource_label: string | null; reason: string };

/** 업무 감사 조회(읽기 전용). 시스템 전체는 SYSTEM 권한, 프로젝트는 그 프로젝트 권한으로 본다. */
export function AuditPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [scope, setScope] = useState("");
  const [events, setEvents] = useState<Event[]>([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false); // 첫 응답(성공·실패)이 왔는가. 범위를 바꿔 다시 읽을 때는 옛 표를 둔다

  useEffect(() => {
    listProjects().then(setProjects, () => setProjects([]));
  }, []);
  useEffect(() => {
    setError("");
    api.get<{ items: Event[] }>(`/audit-events${scope ? `?project_id=${scope}` : ""}`).then(
      (r) => { setEvents(r.items); setLoaded(true); },
      (e) => { setEvents([]); setError(showError(e)); setLoaded(true); },
    );
  }, [scope]);

  return (
    <div className="page">
      <PageHead title="변경 이력" coach="누가 무엇을 바꿨는지 봐요." />
      <section className="panel">
        <label data-coach="볼 범위를 골라요.">범위
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">시스템 전체</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
      </section>
      {error && <p role="alert">{error}</p>}
      <section className="panel">
        <h2>기록</h2>
        {/* 안에 누를 것이 없는 표라, 휴대폰에서 가로로 넘길 때 키보드로도 스크롤하도록 감싼 상자가 포커스를 받는다 */}
        <div className="scroll-x" role="region" aria-label="기록 표" tabIndex={0}>
        <table className="data" aria-label="감사 이벤트">
          <thead><tr><th>시각</th><th>행위자</th><th>동작</th><th>대상</th><th className="fill">사유</th></tr></thead>
          {!loaded ? <SkeletonRows cols={5} /> : (
          <tbody>
            {events.map((e, i) => (
              <Fragment key={e.id}>
                {/* 같은 날짜를 줄마다 되풀이하지 않고 날짜가 바뀔 때 한 번 머리 줄로 둔다 */}
                {(i === 0 || seoulDay(events[i - 1].at) !== seoulDay(e.at)) && <tr><th colSpan={5} scope="colgroup">{seoulDay(e.at)}</th></tr>}
              <tr>
                <td>{seoulTime(e.at)}</td>
                <td>{e.actor_name ?? "(로그인 전)"}</td>
                <td title={e.action}>{actionLabel(e.action)}</td>
                <td>{targetLabel(e.resource_type, e.resource_id, e.resource_label)}</td>
                <td className="fill">{e.reason}</td>
              </tr>
              </Fragment>
            ))}
          </tbody>
          )}
        </table>
        </div>
      </section>
    </div>
  );
}
