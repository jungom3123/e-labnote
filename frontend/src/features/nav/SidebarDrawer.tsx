import { useEffect, useRef, useState, type ReactNode } from "react";
import { LauncherIcon } from "../home/icons";
import { IconButton } from "./IconButton";

// 서랍이 닫히자마자 머리줄이 바뀌어(홈 <-> 화면) ☰이 새로 그려지면 새 버튼이 포커스를 이어받는다
let closedAt = 0;

/** 휴대폰의 ☰ 버튼과 왼쪽 서랍(네이티브 dialog). 닫히면 포커스를 ☰으로 돌린다. */
export function SidebarDrawer({ children }: { children: (close: () => void) => ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => { closedAt = Date.now(); dialog.current?.close(); };
  const menu = () => anchor.current?.querySelector("button");

  useEffect(() => {
    if (Date.now() - closedAt < 500 && document.activeElement === document.body) menu()?.focus();
  }, []);

  return (
    <>
      <span ref={anchor} className="drawer-anchor">
        <IconButton label="메뉴" icon={<LauncherIcon id="menu" />} popup="dialog" expanded={open} onClick={() => { setOpen(true); dialog.current?.showModal(); }} />
      </span>
      <dialog ref={dialog} className="drawer" aria-label="메뉴" onClose={() => { setOpen(false); menu()?.focus(); }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        {open && children(close)}
      </dialog>
    </>
  );
}
