import { useEffect, useState } from "react";
import { listReports } from "../daily-notes/api";
import { listInbox } from "../reviews/api";

export type TodayCounts = { drafts: number | null; reviews: number | null; loading: boolean };

/** 홈의 할 일 숫자(A-197·A-198): 기존 API(보고서 목록·검토함)로 센다. 못 읽은 숫자(권한 없음 등)는 null이라 그리지 않는다. */
export function useTodayCounts(reviewOnly: boolean): TodayCounts {
  const [counts, setCounts] = useState<TodayCounts>({ drafts: null, reviews: null, loading: true });

  useEffect(() => {
    let live = true;
    let pending = reviewOnly ? 1 : 2; // 두 요청이 모두 끝나면(성공이든 실패든) 스켈레톤을 끝낸다

    const set = (k: "drafts" | "reviews") => (n: number | null) => {
      pending -= 1;

      if (live) setCounts((c) => ({ ...c, [k]: n, loading: pending > 0 }));
    };

    if (!reviewOnly) listReports({ mine: true, q: "", authorId: "", dateFrom: "", dateTo: "" }).then((rows) => rows.filter((r) => r.has_my_draft && r.workflow_state === "DRAFT").length, () => null).then(set("drafts"));

    listInbox().then((l) => l.length, () => null).then(set("reviews"));

    return () => { live = false; };
  }, [reviewOnly]);

  return counts;
}
