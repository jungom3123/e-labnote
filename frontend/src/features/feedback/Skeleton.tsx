import { ReactNode } from "react";

const WAIT = "불러오는 중이에요";

/** 스켈레톤 상자. 영역 하나에 하나만 둔다. 300ms 안에 응답이 오면 CSS가 보이지 않게 둔다(D-94). */
export function Skeleton({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={className ? `skeleton ${className}` : "skeleton"} aria-busy="true">
      <span className="sr-only" role="status">{WAIT}</span>
      {children}
    </div>
  );
}

/** 뼈대 하나. 글자 없는 빈 요소다. */
export function Bone({ kind = "text", short }: { kind?: "title" | "heading" | "text" | "label" | "field" | "avatar"; short?: boolean }) {
  return <span className={short ? `bone bone-${kind} short` : `bone bone-${kind}`} />;
}

/** 실제 `<table>` 안 `<tbody>` 자리에 놓는 표 행. 그 자체가 상자다. */
export function SkeletonRows({ cols, rows = 5 }: { cols: number; rows?: number }) {
  return (
    <tbody className="skeleton" aria-busy="true">
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} aria-hidden={r > 0 || undefined}>
          {Array.from({ length: cols }, (_c, c) => (
            <td key={c} aria-hidden={(r === 0 && c > 0) || undefined}>
              <Bone />
              {r === 0 && c === 0 && <span className="sr-only" role="status">{WAIT}</span>}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

/** 목록 줄. `Skeleton` 안에 넣는다. */
export function SkeletonLines({ rows = 3, avatar }: { rows?: number; avatar?: boolean }) {
  return (
    <div className="skeleton-lines" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-line">
          {avatar && <Bone kind="avatar" />}
          <Bone />
        </div>
      ))}
    </div>
  );
}

/** 입력칸 하나(라벨 + 칸). `Skeleton` 안에 넣는다. */
export function SkeletonField() {
  return (
    <div className="skeleton-field">
      <Bone kind="label" short />
      <Bone kind="field" />
    </div>
  );
}

/** 타일·카드 하나. `frame`은 실제 화면이 쓰는 틀 클래스 이름이다. `Skeleton` 안에 넣는다. */
export function SkeletonCard({ frame, lines = 2, icon }: { frame: string; lines?: 1 | 2; icon?: boolean }) {
  return (
    <div className={frame}>
      {icon && <Bone kind="avatar" />}
      <Bone />
      {lines === 2 && <Bone kind="label" short />}
    </div>
  );
}
