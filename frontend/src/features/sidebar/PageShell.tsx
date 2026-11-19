import { useRef, type ReactNode } from "react";
import { StepSidebar } from "./StepSidebar";

/** 화면 왼쪽 사이드바 + 화면 본문. 화면은 `data-step`·`data-section` 속성만 달고 사이드바를 모른다(D-46). */
export function PageShell({ children }: { children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);

  return (
    <div className="shell">
      <div className="shell-grid">
        <StepSidebar body={body} />
        <div className="shell-body" ref={body}>{children}</div>
      </div>
    </div>
  );
}
