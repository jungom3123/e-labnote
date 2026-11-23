// 어두운 모드 끄기(A-191): 기기 설정이 어두워도 밝은 화면을 쓰려면 html[data-theme=light]. 이 기기의 브라우저에만 기억한다.
const KEY = "eln:theme";

export const followsDark = () => localStorage.getItem(KEY) !== "light";

export function applyTheme() {
  if (followsDark()) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = "light";
}

export function setFollowDark(on: boolean) {
  if (on) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, "light");

  applyTheme();
}
