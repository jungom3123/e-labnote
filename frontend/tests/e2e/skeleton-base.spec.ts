import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";
import { holdGets, mountSkeletons } from "./skeleton-helpers";

// T57 묶음 0: 300ms 지연(D-94)과 맥박(A-238)이 Chromium에서 상자·tbody 모두 기대대로 도는지 확인한다.
test("스켈레톤은 300ms 뒤에 보이고 aria-busy를 가진다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await mountSkeletons(page);

  for (const id of ["probe-box", "probe-rows"]) {
    const box = page.locator(`#${id}`);

    await expect(box).toHaveAttribute("aria-busy", "true");
    await expect(box).toHaveCSS("animation-name", "skeleton-wait");
    await expect(box).toHaveCSS("animation-duration", "0.3s");
  }

  // 그려진 직후에는 둘 다 숨겨져 있고, 300ms가 지나면 보인다
  await page.evaluate(() => { document.getElementById("skeleton-probe")?.remove(); });
  await mountSkeletons(page);

  const states = await page.evaluate(async () => {
    const vis = () => ["probe-box", "probe-rows"].map((id) => getComputedStyle(document.getElementById(id)!).visibility);
    const early = vis();

    await new Promise((r) => setTimeout(r, 450));

    return { early, late: vis() };
  });

  expect(states.early).toEqual(["hidden", "hidden"]);
  expect(states.late).toEqual(["visible", "visible"]);
  await expect(page.locator("#probe-box").getByRole("status").filter({ hasText: "불러오는 중이에요" })).toHaveCount(1);
});

test("뼈대는 선색과 종이색 사이를 오가고 동작 줄이기에서는 멈춘다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await mountSkeletons(page);

  const bone = page.locator("#probe-bone");

  await expect(bone).toHaveCSS("animation-name", "skeleton-pulse");
  await expect(bone).toHaveCSS("animation-duration", "1.2s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(bone).toHaveCSS("animation-name", "none");
  await expect(page.locator("#probe-box")).toHaveCSS("animation-name", "skeleton-wait");
});

test("holdGets는 읽기 응답을 풀어 줄 때까지 붙잡는다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  const hold = await holdGets(page);
  const pending = page.evaluate(async () => (await fetch("/api/v1/projects")).status);
  const raced = await Promise.race([pending.then(() => "done"), new Promise((r) => setTimeout(() => r("held"), 500))]);

  expect(raced).toBe("held");
  await hold.release();
  expect(await pending).toBeLessThan(500);
});
