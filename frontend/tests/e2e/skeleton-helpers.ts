import type { Page } from "@playwright/test";

/** `GET /api/v1/**` 응답을 풀어 주기 전까지 붙잡는다(시간에 기대지 않고 읽는 중 상태를 만든다). 로그인 확인(`/me`)은 붙잡지 않는다. */
export async function holdGets(page: Page, skip: RegExp = /\/(me|auth|health|capabilities)(\/|\?|$)/) {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => { open = resolve; });

  await page.route("**/api/v1/**", async (route) => {
    if (route.request().method() === "GET" && !skip.test(route.request().url())) await gate;

    await route.continue().catch(() => {});
  });

  return {
    async release() {
      open();
      await page.unrouteAll({ behavior: "ignoreErrors" });
    },
  };
}

/** 앱 쪽 화면을 아직 안 고친 묶음 0에서 CSS를 시험하려고 `Skeleton`·`SkeletonRows`와 같은 마크업을 쪽에 직접 넣는다. */
export async function mountSkeletons(page: Page) {
  await page.evaluate(() => {
    const host = document.createElement("div");

    host.id = "skeleton-probe";
    host.innerHTML =
      '<div class="skeleton" id="probe-box" aria-busy="true"><span class="sr-only" role="status">불러오는 중이에요</span><span class="bone bone-text" id="probe-bone"></span></div>' +
      '<table class="data"><tbody class="skeleton" id="probe-rows" aria-busy="true"><tr><td><span class="bone"></span><span class="sr-only" role="status">불러오는 중이에요</span></td></tr></tbody></table>';
    document.body.append(host);
  });
}
