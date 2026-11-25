import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";

test("잘못된 암호는 거부하고 계정 존재 여부를 드러내지 않는다", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("로그인 아이디").fill(E2E_USER.login);
  await page.getByLabel("암호").fill("wrong-password");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByRole("alert")).toHaveText("로그인 정보를 확인하세요.");
});

test("로그인 후 로그아웃하면 세션이 남지 않는다", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("로그인 아이디").fill(E2E_USER.login);
  await page.getByLabel("암호").fill(E2E_USER.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByText(`${E2E_USER.display}님`)).toBeVisible();

  // 새로고침해도 서버 세션으로 로그인 상태 유지
  await page.reload();
  await expect(page.getByText(`${E2E_USER.display}님`)).toBeVisible();

  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByLabel("로그인 아이디")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("로그인 아이디")).toBeVisible();
});

test("암호를 잊었어요 요청은 계정 존재와 무관하게 같은 안내를 보여준다", async ({ page }) => {
  for (const login of [E2E_MEMBER.login, "no-such-user"]) {
    await page.goto("/");
    await page.getByRole("button", { name: "암호를 잊었어요" }).click();
    await expect(page.getByRole("heading", { name: "암호 재설정 요청" })).toBeVisible();
    await expect(page.getByLabel("암호", { exact: true })).toHaveCount(0);
    await page.getByLabel("로그인 아이디").fill(login);
    await page.getByRole("button", { name: "재설정 요청" }).click();
    await expect(page.getByRole("status").filter({ hasText: "요청을 보냈어요" })).toHaveText("요청을 보냈어요. 관리자가 재설정 링크를 전달할 때까지 기다리세요.");
  }

  await page.getByRole("button", { name: "로그인으로 돌아가기" }).click();
  await expect(page.getByLabel("암호", { exact: true })).toBeVisible();
});

test("한글 화면은 앱이 제공하는 Pretendard 서체로 그린다", async ({ page }) => {
  await page.goto("/");
  // 두 칸(A-200): 왼쪽 소개에 앱 이름, 폼 제목은 로그인. 휴대폰(390px)에서는 소개가 폼 위로 접힌다
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("로그인");
  await expect(page.getByRole("region", { name: "케미존 전자연구노트" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });

  const [intro, form] = [(await page.locator(".auth-intro").boundingBox())!, (await page.locator(".auth-box").boundingBox())!];

  expect(intro.y + intro.height).toBeLessThanOrEqual(form.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 800 });

  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;

    return [...document.fonts].some((f) => f.family.includes("Pretendard") && f.status === "loaded");
  });

  expect(loaded).toBe(true);
});

// A-152: 검토 전용 체크박스와 필수 `*`가 없고, 암호를 잊었어요는 로그인 버튼 줄 오른쪽(입력칸 오른쪽 끝에 맞춤)
test("로그인 화면: 체크박스·필수 표시 없음, 암호를 잊었어요는 로그인 오른쪽", async ({ page }) => {
  await page.goto("/");

  const star = (name: string) => page.locator("label").filter({ has: page.getByLabel(name, { exact: true }) })
    .evaluate((el) => getComputedStyle(el, "::after").content);

  await expect(page.getByRole("checkbox")).toHaveCount(0);
  expect(await star("로그인 아이디")).toBe("none");
  expect(await star("암호")).toBe("none");

  const [input, login, forgot] = [
    await page.getByLabel("암호", { exact: true }).boundingBox(),
    await page.getByRole("button", { name: "로그인" }).boundingBox(),
    await page.getByRole("button", { name: "암호를 잊었어요" }).boundingBox(),
  ];

  expect(Math.abs(forgot!.x + forgot!.width - (input!.x + input!.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(forgot!.y + forgot!.height / 2 - (login!.y + login!.height / 2))).toBeLessThanOrEqual(1);
  expect(forgot!.x).toBeGreaterThan(login!.x + login!.width);

  await page.getByRole("button", { name: "암호를 잊었어요" }).click();
  expect(await star("로그인 아이디")).toBe("none");
});

// A-215: 로그인이 실패하면 입력 묶음이 좌우로 흔들리고(320ms), 오류 문구가 나오며 암호 칸으로 포커스가 간다. 아이디는 지워지지 않는다
test("로그인 실패는 입력 묶음이 흔들리고 암호 칸으로 포커스가 간다", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("로그인 아이디").fill(E2E_USER.login);
  await page.getByLabel("암호").fill("틀린-암호");

  const form = page.locator("form.auth-box");

  // 로딩 버튼의 회전(spin)도 올라오므로 폼 자신의 애니메이션만 본다
  const started = form.evaluate((f: HTMLElement) => new Promise<string>((ok) => {
    const on = (e: AnimationEvent) => {
      if (e.target !== f) return;

      f.removeEventListener("animationstart", on);
      ok(`${e.animationName} ${getComputedStyle(f).animationDuration}`);
    };

    f.addEventListener("animationstart", on);
  }));

  await page.getByRole("button", { name: "로그인" }).click();
  expect(await started).toBe("shake 0.32s");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("암호")).toBeFocused();
  await expect(page.getByLabel("로그인 아이디")).toHaveValue(E2E_USER.login);
});
