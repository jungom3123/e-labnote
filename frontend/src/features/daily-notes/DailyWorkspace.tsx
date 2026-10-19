import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import { listProjects, Project } from "../projects/api";
import { todaySeoul } from "./api";
import { useDayCards } from "./cardStore";
import { NoteCard } from "./NoteCard";
import { SaveStatus } from "./saveQueue";

/** 하루 작성 화면: 같은 날짜의 독립 노트 카드 모음. 날짜는 조회 기준일 뿐 저장된 업무일을 바꾸지 않는다. */
export function DailyWorkspace({ userId }: { userId: string }) {
  const [date, setDate] = useState(todaySeoul());
  const [projects, setProjects] = useState<Project[] | null>(null); // null = 아직 불러오는 중
  const [summary, setSummary] = useState("");
  const day = useDayCards(date);
  const statuses = useRef(new Map<string, SaveStatus>());

  function changeDate(next: string) {
    if (!next) return;
    const unsaved = [...statuses.current.values()].filter((s) => s === "dirty" || s === "saving" || s === "failed" || s === "conflict").length;

    // 날짜 이동 전 미저장·실패 카드를 안내한다(저장된 업무일은 바꾸지 않는다)
    if (unsaved && !window.confirm(`저장되지 않은 노트가 ${unsaved}건 있습니다. 다른 날짜로 이동할까요? (서버에 저장된 내용만 다시 불러옵니다)`)) return;
    statuses.current.clear();
    setDate(next);
  }

  const [writable, setWritable] = useState<Set<string> | undefined>(undefined);

  useEffect(() => {
    listProjects().then(setProjects, () => setProjects([]));
    // 메뉴·선택지 표시용일 뿐, 실제 권한은 서버가 매 요청 검사한다
    api.get<{ grants: { action: string; scope_type: string; scope_id: string | null }[] }>("/me/capabilities").then((caps) => {
      const g = caps.grants.filter((x) => x.action === "notes.create");

      setWritable(g.some((x) => x.scope_type === "SYSTEM") ? undefined : new Set(g.map((x) => x.scope_id ?? "")));
    }, () => setWritable(undefined));
  }, []);

  // 두 목록이 모두 온 뒤에만 판단한다. 권한만 먼저 오면 버튼이 잠깐 꺼져 그 사이 클릭이 무시됐다(CI e2e 실측).
  const noWritable = writable !== undefined && projects !== null && !projects.some((p) => p.status === "ACTIVE" && writable.has(p.id));

  async function saveAll() {
    setSummary("");
    const r = await day.saveAll();
    setSummary(`${r.ok}건 저장, ${r.failed}건 실패`);
  }

  return (
    <main className="page">
      <div style={{ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" }}>
        <h1 style={{ margin: 0 }}>하루 작성</h1>
        <label>업무일 <input type="date" value={date} onChange={(e) => changeDate(e.target.value)} /></label>
        <button className="primary" onClick={day.add} disabled={noWritable}>노트 추가</button>
        <button onClick={saveAll}>전체 저장</button>
        {summary && <span role="status" aria-label="일괄 결과">{summary}</span>}
      </div>
      {noWritable && (
        <p className="notice info">노트를 쓸 수 있는 프로젝트가 없습니다. 관리자에게 프로젝트의 Author 권한을 요청하세요. 관리자라면 위쪽 ‘프로젝트’ 메뉴에서 프로젝트를 먼저 만드세요.</p>
      )}
      {day.error && <p role="alert">{day.error}</p>}
      {day.cards.map((card) => (
        <NoteCard
          key={card.localId}
          card={card}
          userId={userId}
          workDate={date}
          onStatus={(s) => statuses.current.set(card.localId, s)}
          projects={projects ?? []}
          writable={writable}
          onCreated={(d) => day.created(card.localId, d)}
          onHide={() => day.hide(card.localId)}
          onVoided={() => day.remove(card.localId)}
          register={(save) => day.register(card.localId, save)}
        />
      ))}
      {day.cards.length === 0 && !noWritable && <p>이 날짜에 작성 중인 노트가 없습니다. ‘노트 추가’로 시작하세요.</p>}
    </main>
  );
}
