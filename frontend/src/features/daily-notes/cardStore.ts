import { useCallback, useEffect, useRef, useState } from "react";
import { newRequestKey } from "../../api/client";
import { Draft, listDay } from "./api";

/** 카드는 서버 초안(note_id 있음) 또는 아직 프로젝트를 고르지 않은 새 카드다. 새 카드는 서버 연구노트가 아니다. */
export type Card = { localId: string; createKey: string; draft: Draft | null };

export function useDayCards(date: string) {
  const [cards, setCards] = useState<Card[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const savers = useRef(new Map<string, () => Promise<boolean>>());

  useEffect(() => {
    let alive = true;
    setError("");
    listDay(date).then(
      (drafts) => {
        if (!alive) return;
        const ids = new Set(drafts.map((d) => d.note_id));
        // 목록이 늦게 도착해도 방금 추가한(또는 막 생성 중인) 카드를 지우지 않는다
        setCards((prev) => [
          ...drafts.map((d) => ({ localId: d.note_id, createKey: "", draft: d })),
          ...prev.filter((c) => c.createKey && (!c.draft || (!ids.has(c.draft.note_id) && c.draft.work_date === date))),
        ]);
      },
      (e) => alive && setError(e.message),
    );
    setHidden(new Set());

    return () => {
      alive = false;
    };
  }, [date]);

  const add = () => setCards((c) => [...c, { localId: newRequestKey(), createKey: newRequestKey(), draft: null }]);

  const created = (localId: string, draft: Draft) =>
    setCards((c) => c.map((x) => (x.localId === localId ? { ...x, draft } : x)));

  /** 닫기: 화면에서만 숨긴다. 서버 초안은 그대로다. */
  const hide = (localId: string) => setHidden((h) => new Set(h).add(localId));
  /** 폐기 확정 후 목록에서 뺀다. */
  const remove = (localId: string) => setCards((c) => c.filter((x) => x.localId !== localId));

  const register = useCallback((localId: string, save: (() => Promise<boolean>) | null) => {
    if (save) savers.current.set(localId, save);
    else savers.current.delete(localId);
  }, []);

  /** 전체 저장: 카드별 독립 저장 요청. 한 카드 실패가 다른 카드를 취소하지 않는다. */
  async function saveAll() {
    const results = await Promise.allSettled([...savers.current.values()].map((save) => save()));
    const ok = results.filter((r) => r.status === "fulfilled" && r.value).length;

    return { ok, failed: results.length - ok };
  }

  return { cards: cards.filter((c) => !hidden.has(c.localId)), error, add, created, hide, remove, register, saveAll };
}
