/** 단계의 필수 입력(`data-required`) 값들이 하나 이상이고 전부 채워졌는가. 순서·포커스와 무관하다. */
export const isDone = (values: string[]) => values.length > 0 && values.every((v) => v.trim() !== "");

/** 현재 강조할 항목: 포커스한 단계가 먼저, 없으면 스크롤 위치. */
export const currentIndex = (focused: number | null, spied: number | null) => focused ?? spied;
