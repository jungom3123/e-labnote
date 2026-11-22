import { useRef, useState, type ReactNode } from "react";
import { LauncherIcon } from "../home/icons";
import { IconButton } from "./IconButton";

/** 휴대폰의 ☰ 버튼과 왼쪽 서랍(네이티브 dialog). 닫히면 포커스를 ☰으로 돌린다. */
export function SidebarDrawer({ children }: { children: (close: () => void) => ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => dialog.current?.close();
  const menu = () => anchor.current?.querySelector("button");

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
