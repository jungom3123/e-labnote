import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { listProjects } from "../projects/api";

type Step = { label: string; href: string; done: boolean; hint: string };

const HIDE_KEY = "eln.setup-checklist.hidden";

function hidden(): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) === "1";
  } catch {
    return false; // 저장소를 못 쓰는 브라우저에서는 계속 보여 준다
  }
}

/** 새 설치 직후 관리자에게만 보이는 ‘설치 후 할 일’. 모두 끝나면 사라진다. */
export function SetupChecklist() {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [closed, setClosed] = useState(hidden);

  useEffect(() => {
    if (closed) return;
    Promise.all([
      api.get<{ is_active: boolean }[]>("/users").catch(() => []),
      listProjects().catch(() => []),
      api.get<{ cards: { key: string; status: string }[] }>("/operations").catch(() => ({ cards: [] })),
    ]).then(([users, projects, ops]) => {
      const card = (key: string) => ops.cards.find((c) => c.key === key)?.status;
      setSteps([
        { label: "프로젝트 만들기", href: "#/projects", done: projects.some((p) => !p.is_common),
          hint: "프로젝트를 만든 사람은 그 프로젝트의 관리자이자 Author가 됩니다." },
        { label: "연구원 계정 만들기", href: "#/users", done: users.filter((u) => u.is_active).length > 1,
          hint: "계정마다 나오는 암호 설정 링크를 본인에게 전달합니다." },
        { label: "Author·Approver 권한 주기", href: "#/permissions", done: false,
          hint: "같은 프로젝트에서 한 사람에게 작성과 검토를 함께 줄 수 없습니다." },
        { label: "첫 백업·복구 시험 확인", href: "#/operations", done: card("backup") === "OK" && card("restore_drill") === "OK",
          hint: "서버가 매일 자동으로 합니다. 바로 하려면 서버 PC에서 eln backup을 실행하세요." },
      ]);
    });
  }, [closed]);

  if (closed || !steps || steps.filter((s) => s.done).length >= 3) return null;

  function close() {
    try {
      localStorage.setItem(HIDE_KEY, "1");
    } catch {
      // 다음 방문에 다시 보일 뿐이다
    }

    setClosed(true);
  }

  return (
    <section className="panel" aria-label="설치 후 할 일" style={{ margin: "var(--space-xl) var(--space-xl) 0", maxWidth: 1032 }}>
      <h2>설치 후 할 일</h2>
      <ol className="stack" style={{ margin: 0, paddingLeft: 20 }}>
        {steps.map((s) => (
          <li key={s.label}>
            <strong>{s.label}</strong> {s.done ? <span className="badge ok">완료</span> : <a href={s.href}>바로 가기</a>}
            <br /><small>{s.hint}</small>
          </li>
        ))}
      </ol>
      <div><button className="small" onClick={close}>다시 보지 않기</button></div>
    </section>
  );
}
