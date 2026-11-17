import { ApiError } from "../../api/client";

// 오류 배너·스낵바·완료 화면의 작은 저장소(React 밖). Feedback.tsx가 그린다.
export type Kind = "banner" | "snack" | "celebrate";

let state = { banner: "", bannerKey: 0, snack: "", celebrate: "" };
const listeners = new Set<() => void>();
const timers: Partial<Record<Kind, ReturnType<typeof setTimeout>>> = {};

const set = (p: Partial<typeof state>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };

export const getState = () => state;

export const subscribe = (l: () => void) => {
  listeners.add(l);

  return () => { listeners.delete(l); };
};

export function dismiss(kind: Kind) {
  clearTimeout(timers[kind]);
  set({ [kind]: "" });
}

// catch 변수는 unknown이다. 이 함수들이 그 경계에서 instanceof로 좁힌다
/** 입력칸에 묶인 검증 오류인가: 400·422이고 fields가 하나 이상 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters
export const isFieldError = (e: unknown): e is ApiError =>
  e instanceof ApiError && (e.status === 400 || e.status === 422) && Object.keys(e.fields ?? {}).length > 0;

/** 화면 위 오류 배너. 같은 글이어도 key를 올려 다시 읽히게 한다 */
export const banner = (message: string) => set({ banner: message, bannerKey: state.bannerKey + 1 });

/** 입력 오류면 화면에 쓸 글을 돌려주고, 아니면 배너에 올리고 ""을 돌려준다 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters
export function showError(e: unknown): string {
  if (isFieldError(e)) return [e.message, ...Object.values(e.fields)].join(" ");

  banner(e instanceof ApiError ? e.message : e instanceof TypeError ? "서버에 연결하지 못했습니다." : "문제가 생겼습니다.");

  return "";
}

function timed(kind: "snack" | "celebrate", message: string, ms: number) {
  clearTimeout(timers[kind]);
  set({ [kind]: message });
  timers[kind] = setTimeout(() => dismiss(kind), ms);
}

/** 4초 스낵바 */
export const snackbar = (message: string) => timed("snack", message, 4000);

/** 3초 완료 화면 */
export const celebrate = (message: string) => timed("celebrate", message, 3000);
