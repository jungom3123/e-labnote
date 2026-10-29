import { useCallback, useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { DEFAULT_LAYOUT, type Layout } from "./registry";

type HomeLayoutState = { layout: Layout; failed: boolean; save: (l: Layout) => Promise<Layout> };

/** 내 홈 배치. 못 불러오면 기본 배치로 보여주고 failed를 켠다. */
export function useHomeLayout(): HomeLayoutState {
  const [layout, setLayout] = useState<Layout>(DEFAULT_LAYOUT);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;

    api.get<Layout>("/me/home-layout").then(
      (l) => { if (live) setLayout(l); },
      () => { if (live) setFailed(true); },
    );

    return () => { live = false; };
  }, []);

  const save = useCallback(async (l: Layout) => {
    const saved = await api.put<Layout>("/me/home-layout", l, newRequestKey());

    setLayout(saved);
    setFailed(false);

    return saved;
  }, []);

  return { layout, failed, save };
}
