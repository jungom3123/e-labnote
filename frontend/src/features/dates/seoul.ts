// 화면의 날짜·시각은 모두 서울 시간으로 보인다(서버는 UTC로 준다)
const TZ = "Asia/Seoul";
const DAY = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ });
const MINUTE = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });

/** YYYY-MM-DD. 시각을 주지 않으면 오늘 */
export const seoulDay = (iso?: string) => DAY.format(iso ? new Date(iso) : new Date());

/** YYYY-MM-DD HH:mm */
export const seoulMinute = (iso: string) => MINUTE.format(new Date(iso));

/** 2026. 11. 20. 오후 6:07:48 */
export const seoulDateTime = (iso: string) => new Date(iso).toLocaleString("ko-KR", { timeZone: TZ });

/** 오후 6:07:48 (날짜는 묶음 머리에 따로 둘 때) */
export const seoulTime = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { timeZone: TZ });
