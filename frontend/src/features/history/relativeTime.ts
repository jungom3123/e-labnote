/** 의견 시각: 방금 · N분 전 · N시간 전 · N일 전, 7일부터는 서울 날짜(AT-161). */
export function relativeTime(iso: string, now: Date): string {
  const sec = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);

  if (sec < 60) return "방금";

  if (sec < 3600) return `${Math.floor(sec / 60)}분 전`;

  if (sec < 86400) return `${Math.floor(sec / 3600)}시간 전`;

  if (sec < 7 * 86400) return `${Math.floor(sec / 86400)}일 전`;

  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
}
