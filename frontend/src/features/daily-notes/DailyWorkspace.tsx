import { useEffect, useRef, useState } from "react";
import { listProjects, Project } from "../projects/api";
import { todaySeoul } from "./api";
import { useDayCards } from "./cardStore";
import { NoteCard } from "./NoteCard";
import { SaveStatus } from "./saveQueue";

/** 하루 작성 화면: 같은 날짜의 독립 노트 카드 모음. 날짜는 조회 기준일 뿐 저장된 업무일을 바꾸지 않는다. */
export function DailyWorkspace({ userId }: { userId: string }) {
  const [date, setDate] = useState(todaySeoul());
  const [projects, setProjects] = useState<Project[]>([]);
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

  useEffect(() => {
    listProjects().then(setProjects, () => setProjects([]));
  }, []);

  async function saveAll() {
    setSummary("");
    const r = await day.saveAll();
    setSummary(`${r.ok}건 저장, ${r.failed}건 실패`);
  }

  return (
    <main style={{ padding: 16, display: "grid", gap: 12, maxWidth: 900 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" }}>
        <h1 style={{ margin: 0 }}>하루 작성</h1>
        <label>업무일 <input type="date" value={date} onChange={(e) => changeDate(e.target.value)} /></label>
        <button onClick={day.add}>노트 추가</button>
        <button onClick={saveAll}>전체 저장</button>
        {summary && <span role="status" aria-label="일괄 결과">{summary}</span>}
      </div>
      {day.error && <p role="alert">{day.error}</p>}
      {day.cards.map((card) => (
        <NoteCard
          key={card.localId}
          card={card}
          userId={userId}
          workDate={date}
          onStatus={(s) => statuses.current.set(card.localId, s)}
          projects={projects}
          onCreated={(d) => day.created(card.localId, d)}
          onHide={() => day.hide(card.localId)}
          onVoided={() => day.remove(card.localId)}
          register={(save) => day.register(card.localId, save)}
        />
      ))}
      {day.cards.length === 0 && <p>이 날짜에 작성 중인 노트가 없습니다. ‘노트 추가’로 시작하세요.</p>}
    </main>
  );
}
