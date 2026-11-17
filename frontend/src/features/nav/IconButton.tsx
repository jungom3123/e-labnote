import { useId, useState, type JSX, type ReactNode } from "react";

type Props = {
  label: string; icon: JSX.Element; href?: string; current?: boolean; expanded?: boolean; controls?: string;
  onClick?: () => void; children?: ReactNode; describedBy?: string; popup?: "dialog"; pressed?: boolean; disabled?: boolean;
};

/** 아이콘만 있는 이동·열기 버튼. 이름은 aria-label, 툴팁은 hover·키보드 포커스에서 보이고 Esc로 닫힌다. */
export function IconButton({ label, icon, href, current, expanded, controls, onClick, children, describedBy, popup, pressed, disabled }: Props) {
  const tip = useId();
  const [quiet, setQuiet] = useState(false);

  const common = {
    className: "icon-button",
    "aria-label": label,
    "aria-describedby": describedBy ? `${tip} ${describedBy}` : tip,
    onClick,
    onKeyDown: (e: { key: string }) => { if (e.key === "Escape") setQuiet(true); },
    onBlur: () => setQuiet(false),
    onMouseLeave: () => setQuiet(false),
  };

  const body = (
    <>
      {icon}
      {children}
      <span role="tooltip" id={tip} className={quiet ? "tooltip quiet" : "tooltip"}>{label}</span>
    </>
  );

  return href
    ? <a {...common} href={href} aria-current={current ? "page" : undefined}>{body}</a>
    : <button {...common} type="button" aria-expanded={expanded} aria-controls={controls} aria-haspopup={popup} aria-pressed={pressed} disabled={disabled}>{body}</button>;
}
