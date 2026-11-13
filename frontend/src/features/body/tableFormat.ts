// 표 칸 서식 토큰(T37, A-106). 서버 허용 목록(backend/apps/notes/body.py)과 같아야 한다. 색 값은 styles.css 한 곳에만 있다.
export const CELL_FORMATS = {
  bg: { label: "배경색", none: "(없음)", options: [["yellow", "노랑"], ["green", "초록"], ["blue", "파랑"], ["red", "빨강"], ["purple", "보라"], ["gray", "회색"]] },
  size: { label: "글자 크기", none: "보통", options: [["S", "작게"], ["L", "크게"], ["XL", "아주 크게"]] },
  bw: { label: "테두리 굵기", none: "보통", options: [[2, "굵게"], [3, "아주 굵게"]] },
  bc: { label: "테두리 색", none: "(기본)", options: [["black", "검정"], ["red", "빨강"], ["blue", "파랑"], ["green", "초록"], ["gray", "회색"]] },
} as const;

export type CellFormatName = keyof typeof CELL_FORMATS;

export const CELL_FORMAT_NAMES: CellFormatName[] = ["bg", "size", "bw", "bc"];

type Token = string | number;

export type AttrIn = Token | boolean | number[] | null | undefined;

// 목록에 있는 값만 통과(붙여넣기·저장 값 모두). 없으면 null. bw는 숫자만, 나머지는 문자열만.
export function cellToken(name: CellFormatName, value: AttrIn): Token | null {
  const options: readonly (readonly [Token, string])[] = CELL_FORMATS[name].options;
  const hit = options.find(([v]) => v === value);

  return hit ? hit[0] : null;
}
