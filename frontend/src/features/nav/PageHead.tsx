import type { ReactNode } from "react";

/** 화면 머리(A-130): 왼쪽 h1, 옆 meta(이름·상태·Hint), 오른쪽 끝 .actions. 홈·로그인·암호 재설정은 쓰지 않는다. */
export function PageHead({ title, coach, meta, crumb, sub, children }: { title: ReactNode; coach?: string; meta?: ReactNode; crumb?: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      {crumb && <p className="crumb">{crumb}</p>}
      <h1 data-coach={coach}>{title}</h1>
      {meta}
      {children && <div className="actions">{children}</div>}
      {sub && <div className="sub">{sub}</div>}
    </header>
  );
}
