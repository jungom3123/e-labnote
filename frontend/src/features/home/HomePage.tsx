import { useEffect, useRef, useState, type ReactNode } from "react";
import { useHeaderHeight } from "../nav/useHeaderHeight";
import { ConnectionSignal } from "../connection/ConnectionSignal";
import { LauncherEditor } from "./LauncherEditor";
import { LauncherGrid, LauncherSkeleton, type Unread } from "./LauncherGrid";
import type { useHomeLayout } from "./layout";
import { RecentNotifications } from "./RecentNotifications";
import { Skeleton, SkeletonCard } from "../feedback/Skeleton";
import { useTodayCounts } from "./counts";
import { orderedItems, type Block, type LauncherItem } from "./registry";

type Props = {
  reviewOnly: boolean; badge: Unread | null; layout: ReturnType<typeof useHomeLayout>;
  // ready: 배치와 권한을 다 읽었다(흐림이 바뀌며 깜빡이지 않게 그 전에는 그리드를 그리지 않는다)
  ready: boolean; block: (i: LauncherItem) => Block; onBlocked: (i: LauncherItem) => void;
  menu?: ReactNode; // 휴대폰 ☰(맨 앞)
  // 사이드바 설정의 [홈 아이콘 순서 변경]이 편집 모드를 연다. 시작·끝은 위에서 포커스를 옮기려고 알린다
  editRequested: boolean; onEditStarted: () => void; onEditEnded: () => void;
};

// 표시용 오늘 날짜. 업무일·서버 기록시각과 무관하다(규칙 8).
const TODAY = new Intl.DateTimeFormat("ko-KR", { dateStyle: "full", timeZone: "Asia/Seoul" });

/** 1단계 홈: 머리줄, 런처 그리드(또는 순서 편집 모드), 최근 알림. 런처 표시는 편의일 뿐 권한은 서버가 검사한다. */
export function HomePage({ reviewOnly, badge, layout, ready, block, onBlocked, menu, editRequested, onEditStarted, onEditEnded }: Props) {
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState("");
  const head = useRef<HTMLElement>(null);
  const wasEditing = useRef(false);
  const counts = useTodayCounts(reviewOnly);
  // 한 줄 상태(A-197): 할 일이 있을 때만. 알림 수는 타일 배지가 이미 보인다
  const status = (i: LauncherItem) => (i.id === "daily" && counts.drafts ? `작성 중 ${counts.drafts}` : i.id === "reviews" && counts.reviews ? `검토 대기 ${counts.reviews}` : null);
  useHeaderHeight(head);

  useEffect(() => {
    if (!editRequested || reviewOnly) return;

    setSaved("");
    setEditing(true);
    onEditStarted();
  }, [editRequested]);

  // 편집 모드를 마치면 알린다(편집 중에는 잠겨 있어 다시 그린 뒤에 옮긴다)
  useEffect(() => {
    if (wasEditing.current && !editing) onEditEnded();

    wasEditing.current = editing;
  }, [editing]);

  return (
    <>
      <header className="app-header home-head" ref={head}>
        {menu}
        <h1>오늘 할 일</h1>
        <span className="home-date">{TODAY.format(new Date())}</span>
        <span className="home-actions">
          <ConnectionSignal />
        </span>
      </header>
      {layout.failed && <p className="notice info">화면 설정을 불러오지 못해 기본 배치로 보여 줘요.</p>}
      <main className="page home">
        <div className="home-launcher">
          {/* 오늘 할 일 요약(A-198): 기존 API 숫자, 못 읽은 숫자(권한 없음)는 칩을 그리지 않는다. 아래 타일과 같은 칸·높이(T56) */}
          {counts.loading ? (
            <Skeleton className="today-chips launcher-wide">
              {Array.from({ length: reviewOnly ? 2 : 3 }, (_, k) => <SkeletonCard key={k} frame="chip" lines={1} />)}
            </Skeleton>
          ) : (
            <nav className="today-chips launcher-wide" aria-label="할 일 요약">
              {!reviewOnly && counts.drafts !== null && <a className="chip" href="#/daily">작성 중 보고서 <b>{counts.drafts}</b></a>}
              {counts.reviews !== null && <a className="chip" href="#/reviews">검토 대기 <b>{counts.reviews}</b></a>}
              {badge && <a className="chip" href="#/notifications">안 읽은 알림 <b>{badge.unread}</b></a>}
            </nav>
          )}
          {editing && !reviewOnly ? (
            <LauncherEditor layout={layout.layout} block={block} onSave={layout.save} onExit={(message) => { setEditing(false); setSaved(message); }} />
          ) : (
            ready ? <LauncherGrid items={orderedItems(layout.layout)} badge={badge} block={block} onBlocked={onBlocked} grouped status={status} /> : <LauncherSkeleton />
          )}
          {/* 늘 두어야 저장 안내가 읽힌다 */}
          <p role="status" className="launcher-saved">{saved}</p>
        </div>
        <RecentNotifications />
      </main>
    </>
  );
}
