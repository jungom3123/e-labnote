import { useEffect, useState } from "react";
import { listProjects, Project } from "../projects/api";
import { todaySeoul } from "./api";
import { useDayCards } from "./cardStore";
import { NoteCard } from "./NoteCard";

/** 하루 작성 화면: 같은 날짜의 독립 노트 카드 모음. 날짜는 조회 기준일 뿐 저장된 업무일을 바꾸지 않는다. */
export function DailyWorkspace() {
  const [date, setDate] = useState(todaySeoul());
  const [projects, setProjects] = useState<Project[]>([]);
  const [summary, setSummary] = useState("");
  const day = useDayCards(date);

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
        <label>업무일 <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <button onClick={day.add}>노트 추가</button>
        <button onClick={saveAll}>전체 저장</button>
        {summary && <span role="status" aria-label="일괄 결과">{summary}</span>}
      </div>
      {day.error && <p role="alert">{day.error}</p>}
      {day.cards.map((card) => (
        <NoteCard
          key={card.localId}
          card={card}
          workDate={date}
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
