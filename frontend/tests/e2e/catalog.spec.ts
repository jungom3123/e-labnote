import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, openScreen } from "./helpers";

test("원료·로트를 등록한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "실험·원료");

  // T36(A-89): 자료 묶음 선택·만들기와 묶음 배합 등록은 없다
  await expect(page.getByLabel("자료 묶음 선택")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "배합 등록" })).toHaveCount(0);

  const materials = page.getByRole("region", { name: "원료" });

  await materials.getByRole("button", { name: "원료 등록" }).click();

  const matDlg = page.getByRole("dialog", { name: "원료 등록" });

  await matDlg.getByLabel("원료 코드").fill("M-0012");
  await matDlg.getByLabel("원료명").fill("에폭시 수지");
  await matDlg.getByRole("button", { name: "등록" }).click();
  await expect(matDlg).toHaveCount(0);
  await expect(materials).toContainText("에폭시 수지");
  await materials.getByRole("radio", { name: "M-0012 로트 보기" }).check();

  const lots = page.getByRole("region", { name: "로트" });

  await lots.getByRole("button", { name: "로트 등록" }).click();

  const lotDlg = page.getByRole("dialog", { name: "로트 등록" });

  await lotDlg.getByLabel("공급사 로트").fill("0012A");
  await lotDlg.getByRole("button", { name: "등록" }).click();
  await expect(lots).toContainText("0012A");
  // 중복 로트는 거부 사유를 배너로 보여준다
  await lots.getByRole("button", { name: "로트 등록" }).click();
  await lotDlg.getByLabel("공급사 로트").fill("0012A");
  await lotDlg.getByRole("button", { name: "등록" }).click();
  await expect(page.getByRole("alert")).toContainText("이미 등록된 로트");
});

// T48-j / AT-235: 화면에는 목록 표만 있고, 머리글로 정렬하며, 입력 묶음은 창에서 연다
test("실험·원료 화면은 목록 표만 두고 정렬·머리 행 고정·등록 창을 쓴다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "실험·원료");

  const main = page.getByRole("main");

  await expect(main.getByRole("form")).toHaveCount(0);
  await expect(main.getByLabel("원료 코드")).toHaveCount(0);
  await expect(main.getByLabel("공급사 로트")).toHaveCount(0);

  // 취소하면 아무것도 만들지 않는다
  await main.getByRole("button", { name: "원료 등록" }).click();

  const dlg = page.getByRole("dialog", { name: "원료 등록" });

  await dlg.getByLabel("원료 코드").fill("ZZ-CANCEL");
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(main).not.toContainText("ZZ-CANCEL");

  for (const [code, name] of [["SORT-B", "베타"], ["SORT-A", "알파"]]) {
    await main.getByRole("button", { name: "원료 등록" }).click();
    await dlg.getByLabel("원료 코드").fill(code);
    await dlg.getByLabel("원료명").fill(name);
    await dlg.getByRole("button", { name: "등록" }).click();
    await expect(dlg).toHaveCount(0);
  }

  const table = main.getByRole("table", { name: "원료" });
  const codes = async () => (await table.locator("tbody tr td:nth-child(2)").allTextContents()).filter((c) => c.startsWith("SORT-"));
  const head = table.getByRole("columnheader", { name: /^코드/ });

  await expect(head).toHaveAttribute("aria-sort", "none");
  await expect.poll(codes).toHaveLength(2); // 마지막 등록 뒤 목록을 다시 읽은 다음에 원래 순서를 잰다
  const original = await codes();

  await head.getByRole("button").click();
  await expect(head).toHaveAttribute("aria-sort", "ascending");
  expect(await codes()).toEqual([...original].sort());
  await head.getByRole("button").click();
  await expect(head).toHaveAttribute("aria-sort", "descending");
  expect(await codes()).toEqual([...original].sort().reverse());
  await head.getByRole("button").click();
  await expect(head).toHaveAttribute("aria-sort", "none");
  expect(await codes()).toEqual(original);

  // 머리 행 고정: 표를 감싼 상자가 세로로 스크롤하고 머리 칸이 붙는다
  const box = table.locator("xpath=..");

  await expect(box).toHaveClass(/sticky-head/);
  expect(await box.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
  expect(await head.evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
});

test("새 실험·원료 등록 창은 휴대폰 폭에서도 화면 안에 들어온다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await loginAs(page, E2E_USER);
  await openScreen(page, "실험·원료");
  await page.getByRole("region", { name: "원료" }).getByRole("button", { name: "원료 등록" }).click();

  const box = await page.getByRole("dialog", { name: "원료 등록" }).boundingBox();

  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
