import { useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";

type Avatars = Record<string, string>; // 사용자 ID → 사진 data URL(사진이 있는 사람만)

const CHANGED = "eln:avatars-changed";
let cache: Promise<Avatars> | null = null;

// 화면 전체가 한 번만 읽는다. 못 읽으면 다음에 다시 시도하고 그동안은 첫 글자로 보인다
const load = () => (cache ??= api.get<Avatars>("/avatars").catch((): Avatars => {
  cache = null;

  return {};
}));

/** 사용자 사진(없으면 undefined). 내 사진을 바꾸면 이 화면의 모든 사진이 다시 읽힌다. */
export function useAvatar(userId: string) {
  const [src, setSrc] = useState<string>();

  useEffect(() => {
    let live = true;
    const read = () => void load().then((m) => { if (live) setSrc(m[userId]); });

    read();
    addEventListener(CHANGED, read);

    return () => { live = false; removeEventListener(CHANGED, read); };
  }, [userId]);

  return src;
}

/** 내 사진을 바꾼다(null이면 지운다). 지난 의견까지 모두 새 사진으로 보인다(T56). */
export async function saveAvatar(image: string | null) {
  await api.put("/me/avatar", { image }, newRequestKey());
  cache = null;
  dispatchEvent(new Event(CHANGED));
}

/** 사이드바·의견 공통 동그라미: 사진이 있으면 사진, 없으면 이름 첫 글자(T56). */
export function Avatar({ userId, name, className = "avatar" }: { userId: string; name: string; className?: string }) {
  const src = useAvatar(userId);

  return <span className={className} aria-hidden="true">{src ? <img src={src} alt="" /> : [...name][0]}</span>;
}
