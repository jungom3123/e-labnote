import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { createProject, loginAs, openScreen } from "./helpers";

// T29 / AT-103: 배합표 여러 개, 원료 열, 빈 행 저장, 행 복사, 프로젝트 범위 번호
test("배합표를 만들고 원료 열·빈 행·복사·표 전환으로 번호가 프로젝트 안에서 이어진다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await createProject(page, { code: "COAT-1", name: "코팅" });

  await openScreen(page, "실험·원료");
  await page.getByLabel("묶음 이름").fill("코팅 원료");
  await page.getByRole("button", { name: "개인 자료 묶음 만들기" }).click();
  await page.getByLabel("자료 묶음 선택").selectOption({ label: "[개인] 코팅 원료" });
  const materials = page.getByRole("region", { name: "원료" });
  await materials.getByLabel("원료 코드").fill("AC-100");
  await materials.getByLabel("원료명").fill("아크릴 수지");
  await materials.getByRole("button", { name: "원료 등록" }).click();
  await expect(materials).toContainText("AC-100 · 아크릴 수지");

  await openScreen(page, "배합표");
  await expect(page.getByRole("heading", { name: "배합표 정리하기" })).toBeVisible();
  await page.getByLabel("프로젝트").selectOption({ label: "COAT-1 · 코팅" });

  await page.getByRole("button", { name: "배합표 추가" }).click();
  await page.getByLabel("새 배합표 이름").fill("상도");
  await page.getByLabel("역할(선택)").fill("상도");
  await page.getByLabel("표 약어").fill("U");
  await page.getByRole("button", { name: "만들기" }).click();
  const switcher = page.getByLabel("배합표 선택");
  await expect(switcher.locator("option:checked")).toHaveText("U · 상도 · 상도");

  await page.getByRole("group", { name: "단위" }).getByRole("button", { name: "g" }).click();
  await page.getByRole("combobox", { name: "원료 검색" }).fill("아크");
  await expect(page.getByRole("listbox", { name: "원료 제안" })).toContainText("아크릴 수지 · AC-100");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  const grid = page.getByRole("table", { name: "배합표" });
  await expect(grid.getByRole("columnheader", { name: "아크릴 수지 (g)" })).toBeVisible();

  await grid.getByLabel("새 행 아크릴 수지").fill("16.449");
  await page.keyboard.press("Tab"); // 비고 칸(같은 행)
  await page.keyboard.press("Tab"); // 행 밖으로 나가면 저장
  await expect(grid.getByRole("rowheader", { name: "COAT-1-U-001" })).toBeVisible();
  await expect(grid.getByLabel("COAT-1-U-001 아크릴 수지")).toHaveValue("16.449");

  await grid.getByRole("button", { name: "COAT-1-U-001 복사" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("COAT-1-U-002로 복사했습니다.");
  await expect(grid.getByLabel("COAT-1-U-002 아크릴 수지")).toHaveValue("16.449");

  await page.getByRole("button", { name: "배합표 추가" }).click();
  await page.getByLabel("새 배합표 이름").fill("하도");
  await page.getByLabel("역할(선택)").fill("하도");
  await page.getByLabel("표 약어").fill("L");
  await page.getByRole("button", { name: "만들기" }).click();
  await expect(switcher.locator("option:checked")).toHaveText("L · 하도 · 하도");
  await expect(grid.getByRole("rowheader", { name: /COAT-1-/ })).toHaveCount(0);
  await page.getByRole("button", { name: "행 (+)" }).click();
  await expect(grid.getByRole("rowheader", { name: "COAT-1-L-001" })).toBeVisible();

  await switcher.selectOption({ label: "U · 상도 · 상도" });
  await expect(grid.getByRole("rowheader", { name: /COAT-1-U-\d+/ })).toHaveText(["COAT-1-U-001", "COAT-1-U-002"]);

  // 소유자가 아닌 Author: 읽기 전용 + 안내 + 표 복사
  const other = await (await browser.newContext()).newPage();

  await loginAs(other, E2E_MEMBER);
  await openScreen(other, "배합표");
  await expect(other.getByRole("heading", { name: "배합표 정리하기" })).toBeVisible();
  await other.getByLabel("프로젝트").selectOption({ label: "COAT-1 · 코팅" });
  await other.getByLabel("배합표 선택").selectOption({ label: "U · 상도 · 상도" });
  await expect(other.getByText(`이 배합표는 ${E2E_USER.display}만 작성할 수 있습니다. 복사해서 쓰세요.`)).toBeVisible();
  await expect(other.getByRole("table", { name: "배합표" }).getByLabel("새 행 아크릴 수지")).toHaveCount(0);
  await other.getByRole("button", { name: "배합표 복사" }).click();
  await other.getByLabel("표 약어").fill("UM");
  await other.getByRole("button", { name: "만들기" }).click();
  await expect(other.getByLabel("배합표 선택").locator("option:checked")).toContainText("UM");
  await expect(other.getByRole("table", { name: "배합표" }).getByRole("rowheader", { name: "COAT-1-UM-001" })).toBeVisible();
  await expect(other.getByRole("table", { name: "배합표" }).getByLabel("새 행 아크릴 수지")).toBeVisible();

  await openScreen(page, "프로젝트");
  await expect(page.getByRole("option", { name: "약어-실험번호-배합번호" })).toHaveCount(0);
});
