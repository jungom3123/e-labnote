import { expect, type Locator, type Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen, openProjectDialog } from "./helpers";

const DANGER = "rgb(168, 50, 42)";
const y = async (l: Locator) => (await l.boundingBox())!.y;
const pageHeight = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight);

// AT-195 (A-147, T47): 안내 자리 — 일치 없음은 목록 밖의 미리 비워 둔 자리에 알리고 아래 내용을 밀지 않는다
test("원료 검색에서 일치하는 것이 없으면 안내 자리에 알리고 실험·원료 탭으로 가는 바로가기가 있다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "FMSG1", name: "안내 시험" })).json.data.id;
  const t = (await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "표", code: "F" })).json.data.id;

  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);

  await openScreen(page, "배합표");
  await page.getByRole("combobox", { name: /^프로젝트/ }).selectOption({ label: "FMSG1 · 안내 시험" });
  await page.getByRole("button", { name: "열 추가", exact: true }).click();

  const col = page.getByRole("dialog", { name: "열 추가" });
  const search = col.getByRole("combobox", { name: "원료 검색" });
  const name = col.getByLabel("열 이름");
  const before = await y(name);
  const msg = "일치하는 원료가 없어요. 실험·원료 화면에서 등록하세요.";

  await search.fill("없는원료zz");
  await expect(col.getByText(msg)).toBeVisible();
  await expect(search).toHaveAttribute("aria-invalid", "true");
  expect(await search.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(DANGER);
  await expect(col.getByRole("listbox")).toHaveCount(0); // 안내는 제안 목록 안이 아니다
  expect(Math.abs((await y(name)) - before)).toBeLessThanOrEqual(1); // 아래 칸이 밀리지 않는다

  const open = col.getByRole("link", { name: "실험·원료로 이동" });

  await expect(open).toBeVisible();
  expect(await open.locator("svg").innerHTML()).toContain("M14 4h6v6"); // 알림 화면의 바로가기와 같은 그림

  await name.focus(); // 포커스를 잃어도 글과 링크가 남는다
  await expect(col.getByText(msg)).toBeVisible();
  await expect(open).toBeVisible();

  await open.click();
  await expect(page).toHaveURL(/#\/catalog$/);
  await expect(page.getByRole("tab", { name: "실험·원료", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(col).toHaveCount(0);

  // 배합표 탭으로 돌아가 다시 눌러도 탭은 늘지 않는다
  await page.getByRole("tab", { name: "배합표", exact: true }).click();
  await page.getByRole("button", { name: "열 추가", exact: true }).click();
  await col.getByRole("combobox", { name: "원료 검색" }).fill("없는원료zz");
  await col.getByRole("link", { name: "실험·원료로 이동" }).click();
  await expect(page.getByRole("tab")).toHaveCount(2);
});

test("실험 검색과 배합번호 검색의 일치 없음도 같은 안내 자리에 알린다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await createProject(page, { code: "FMSG2", name: "안내 시험2" });

  // 새 실험 양식의 이전 실험 검색
  await openScreen(page, "실험·원료");
  await expect(page.getByRole("checkbox", { name: "내 실험만" })).toHaveCount(0); // A-152
  await page.getByRole("button", { name: "새 실험" }).click();

  const form = page.getByRole("dialog", { name: "새 실험" });
  const search = form.getByRole("combobox", { name: "이전 실험에서 불러오기" });
  const make = form.getByRole("button", { name: "만들기" });
  const makeY = (await y(make)) - (await y(search)); // 검색 칸과 만들기 버튼의 거리

  await search.fill("없는실험zz");
  await expect(page.getByText("일치하는 실험이 없어요.")).toBeVisible();
  await expect(search).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("listbox", { name: /제안/ })).toHaveCount(0);
  expect(Math.abs((await y(make)) - (await y(search)) - makeY)).toBeLessThanOrEqual(1);
  await form.getByRole("button", { name: "취소" }).click();
  await expect(form).toHaveCount(0);

  // 측정 결과 비교의 배합번호 검색: 옆 입력칸과 아래쪽 선이 같고 쪽 높이가 그대로다
  await openScreen(page, "측정 결과");
  const entry = page.getByRole("combobox", { name: "배합번호" });
  await expect(entry).toBeVisible(); // 앞 화면이 아니라 측정 결과 화면에서 잰다
  await page.waitForLoadState("networkidle"); // 화면 목록이 다 그려진 뒤 높이를 잰다
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined)))); // 화면 전환(A-212)이 끝난 자리에서 잰다. 스켈레톤(T57)의 취소·끝없는 애니메이션은 건너뛴다
  const height = await pageHeight(page);

  await entry.fill("없는배합zz");
  await expect(page.getByText("일치하는 배합이 없어요.")).toBeVisible();
  await expect(entry).toHaveAttribute("aria-invalid", "true");
  expect(await pageHeight(page)).toBe(height);

  const select = (await page.getByRole("combobox", { name: "프로젝트" }).first().boundingBox())!;
  const input = (await entry.boundingBox())!;

  expect(Math.abs(select.y + select.height - (input.y + input.height))).toBeLessThanOrEqual(1);
});

test("프로젝트 코드 안내는 자리를 비워 두어 아래 칸이 움직이지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "프로젝트");
  const form = await openProjectDialog(page, "새 프로젝트");
  const code = form.getByLabel("프로젝트 코드");
  const place = form.getByLabel("생성 위치");
  // 위 목록이 늦게 그려져도 흔들리지 않게 코드 칸과 아래 칸의 거리를 잰다
  const gap = async () => (await y(place)) - (await y(code));
  await page.waitForLoadState("networkidle");
  const before = await gap();

  await code.pressSequentially("ab-가 ");
  await expect(form.getByText("영문 대문자와 숫자만 쓸 수 있어요.")).toBeVisible();
  expect(Math.abs((await gap()) - before)).toBeLessThanOrEqual(1);
  await code.fill("ABC");
  await expect(form.locator("#project-code-error")).toHaveText("");
  expect(Math.abs((await gap()) - before)).toBeLessThanOrEqual(1);
});
