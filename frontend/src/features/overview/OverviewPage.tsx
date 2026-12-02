import { useEffect, useState } from "react";
import { showError } from "../feedback/feedback";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";
import { PageHead } from "../nav/PageHead";
import { STATE } from "../reports/ReportsPage";
import { getOverview, Overview } from "./api";
import { Tree, TreeNode } from "./Tree";

/** 읽은 자료를 세 구역의 트리로 바꾼다(A-181). 묶음의 자식 수는 보조 글로, 나머지 글자는 그 항목의 화면 이름이다. */
export function toTrees(d: Overview) {
  const projects = d.projects.map((p): TreeNode => ({
    id: `p:${p.id}`, label: `${p.code} · ${p.name}`, note: p.status === "ARCHIVED" ? "보관" : undefined, href: "#/projects",
    children: [
      {
        id: `p:${p.id}:exp`, label: "실험", note: String(p.experiments.length), paged: true,
        children: p.experiments.map((e) => ({
          id: `e:${e.id}`, label: `${e.code} ${e.title}`.trim(), href: `#/experiments/${e.id}`,
          note: [e.work_date, e.status === "DRAFT" && "작성 중"].filter(Boolean).join(" · ") || undefined,
        })),
      },
      {
        id: `p:${p.id}:tbl`, label: "배합표", note: String(p.tables.length),
        children: p.tables.map((t) => ({
          id: `t:${t.id}`, label: [t.code, t.name, t.role].filter(Boolean).join(" · "), note: String(t.formulations.length), href: "#/formulations", paged: true,
          children: t.formulations.map((f) => ({ id: `f:${f.id}`, label: f.code, href: "#/formulations" })),
        })),
      },
    ],
  }));

  const authors = d.authors.map((a): TreeNode => ({
    id: `a:${a.id}`, label: a.display_name, note: String(a.reports.length), paged: true,
    children: a.reports.map((r) => ({
      id: `r:${r.note_id}`, label: `${r.display_number} ${r.name}`.trim(), note: STATE.get(r.workflow_state) ?? r.workflow_state,
      href: r.has_my_draft && r.workflow_state === "DRAFT" ? `#/reports/${r.note_id}` : `#/notes/${r.note_id}`,
    })),
  }));

  const materials = d.materials.map((m) => ({ id: `m:${m.id}`, label: `${m.code} · ${m.name}`, href: "#/catalog" }));

  return { projects, authors, materials };
}

/** 전체 보기(A-181): 프로젝트·작성자·원료를 트리로 본다. 화면에 들어올 때와 탭의 새로 고침에서만 읽는다. */
export function OverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    getOverview().then(setData, (e) => setError(showError(e) || "전체 보기를 불러오지 못했어요."));
  }, []);

  const head = <PageHead title="전체 보기" coach="프로젝트·작성자·원료별로 기록을 한눈에 봐요." />;

  if (!data) {
    return (
      <div className="page">
        {head}
        {error ? <p role="alert">{error}</p> : (
          <Skeleton>
            {["프로젝트", "작성자", "원료"].map((title) => <section key={title} className="panel"><h2>{title}</h2><SkeletonLines /></section>)}
          </Skeleton>
        )}
      </div>
    );
  }

  const t = toTrees(data);

  const part = (key: string, title: string, nodes: TreeNode[], empty: string) => (
    <section className="panel" aria-label={title}>
      <h2 id={`overview-${key}`}>{title}</h2>
      {nodes.length ? <Tree labelledBy={`overview-${key}`} nodes={nodes} /> : <p role="status">{empty}</p>}
    </section>
  );

  return (
    <div className="page">
      {head}
      {part("projects", "프로젝트", t.projects, "프로젝트가 없어요.")}
      {part("authors", "작성자", t.authors, "보고서가 없어요.")}
      {part("materials", "원료", t.materials, "원료가 없어요.")}
    </div>
  );
}
