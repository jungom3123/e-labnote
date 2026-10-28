import { Fragment, useEffect, useState } from "react";

type Item = { href: string; label: string; show: boolean; badge?: boolean };

type Column = { caption: string; items: Item[] };

type Category = { id: string; label: string; columns: Column[] };

type Unread = { unread: number; show_badge: boolean };

type Props = { hash: string; reviewOnly: boolean; can: (action: string) => boolean; badge: Unread | null };

/** 노트 상세(#/notes/…)는 어느 메뉴에도 속하지 않는다. */
function currentHref(hash: string) {
  return hash === "" ? "#/" : hash.startsWith("#/notes/") ? "" : hash;
}

/** 표시 여부만 걸러낸 메뉴. 보이는 항목이 없는 열·분류는 뺀다. 표시는 편의일 뿐 권한은 서버가 검사한다. */
function buildMenu(reviewOnly: boolean, can: (action: string) => boolean): Category[] {
  const write = !reviewOnly;

  const all: Category[] = [
    {
      id: "record", label: "기록", columns: [
        { caption: "오늘 실험은", items: [{ href: "#/", label: "노트 쓰기", show: write }] },
        { caption: "지난 기록은", items: [{ href: "#/search", label: "노트 찾기", show: true }] },
        { caption: "반복되는 양식은", items: [{ href: "#/templates", label: "템플릿 만들기", show: write }] },
      ],
    },
    {
      id: "review", label: "검토", columns: [
        { caption: "제출된 노트는", items: [{ href: "#/reviews", label: "검토하기", show: true }] },
        { caption: "새 소식은", items: [{ href: "#/notifications", label: "알림 보기", show: true, badge: true }] },
      ],
    },
    {
      id: "data", label: "자료", columns: [
        {
          caption: "실험 자료는", items: [
            { href: "#/projects", label: "프로젝트 관리하기", show: write },
            { href: "#/catalog", label: "실험·원료 등록하기", show: write },
          ],
        },
        { caption: "배합은", items: [{ href: "#/formulations", label: "배합표 정리하기", show: write }] },
        { caption: "결과는", items: [{ href: "#/analytics", label: "측정 결과 모아 보기", show: write }] },
      ],
    },
    {
      id: "admin", label: "관리", columns: [
        { caption: "사람은", items: [{ href: "#/permissions", label: "사용자·권한 설정하기", show: write && (can("permissions.manage") || can("users.manage")) }] },
        { caption: "기록 추적은", items: [{ href: "#/audit", label: "변경 이력 보기", show: write && can("audit.read") }] },
        { caption: "서버는", items: [{ href: "#/operations", label: "서버·백업 관리하기", show: write && can("operations.view") }] },
      ],
    },
  ];

  return all.flatMap((c) => {
    const columns = c.columns.flatMap((col) => {
      const items = col.items.filter((i) => i.show);

      return items.length > 0 ? [{ ...col, items }] : [];
    });

    return columns.length > 0 ? [{ ...c, columns }] : [];
  });
}

function UnreadBadge({ badge }: { badge: Unread | null }) {
  if (!badge?.show_badge || badge.unread <= 0) return null;

  return <span className="badge info" aria-label={`안 읽은 알림 ${badge.unread}건`}> {badge.unread}</span>;
}

/** 헤더 왼쪽 분류 버튼과, 눌렀을 때 헤더 바로 아래에 펼쳐지는 전체 너비 메뉴. 호버로는 열지 않는다. */
export function HeaderMenu({ hash, reviewOnly, can, badge }: Props) {
  const [open, setOpen] = useState<string | null>(null);

  const here = currentHref(hash);
  const menu = buildMenu(reviewOnly, can);
  const panel = menu.find((c) => c.id === open);

  // 화면을 옮기면 닫는다
  useEffect(() => setOpen(null), [hash]);

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      setOpen(null);
      document.getElementById(`menu-btn-${open}`)?.focus();
    };

    const onDown = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-menu]")) setOpen(null);
    };

    // 키보드로 메뉴 밖으로 나가면 닫는다(열린 패널이 포커스 받은 본문을 가리지 않게)
    const onFocus = (e: FocusEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-menu]")) setOpen(null);
    };

    addEventListener("keydown", onKey);
    addEventListener("mousedown", onDown);
    addEventListener("focusin", onFocus);

    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("mousedown", onDown);
      removeEventListener("focusin", onFocus);
    };
  }, [open]);

  return (
    <>
      {menu.map((c) => {
        const current = c.columns.some((col) => col.items.some((i) => i.href === here));

        // 패널을 자기 버튼 바로 뒤에 둬서 Tab이 버튼 → 패널 링크 순서로 간다
        return (
          <Fragment key={c.id}>
            <button
              id={`menu-btn-${c.id}`}
              type="button"
              className="menu-button"
              data-menu
              data-current={current || undefined}
              aria-current={current || undefined}
              aria-expanded={open === c.id}
              aria-controls={open === c.id ? `menu-${c.id}` : undefined}
              onClick={() => setOpen(open === c.id ? null : c.id)}
            >
              {c.label}
              {c.id === "review" && <UnreadBadge badge={badge} />}
            </button>
            {panel?.id === c.id && (
              <nav id={`menu-${panel.id}`} className="menu-panel" data-menu aria-label={`${panel.label} 메뉴`} onClick={(e) => { if (e.target instanceof Element && e.target.closest("a")) setOpen(null); }}>
                {panel.columns.map((col) => (
                  <div key={col.caption} className="menu-column">
                    <p className="menu-caption">{col.caption}</p>
                    <ul>
                      {col.items.map((i) => (
                        <li key={i.href}>
                          <a href={i.href} aria-current={i.href === here ? "page" : undefined}>
                            {i.label}
                            {i.badge && <UnreadBadge badge={badge} />}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </nav>
            )}
          </Fragment>
        );
      })}
    </>
  );
}
