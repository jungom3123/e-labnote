import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

test("폴더·프로젝트를 만들고 이동해도 코드가 유지되며 종료할 수 있다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "프로젝트" }).click();
  await expect(page.getByRole("button", { name: /공통 업무/ })).toBeVisible();

  await page.getByLabel("새 폴더 이름").fill("분석팀");
  await page.getByRole("button", { name: "폴더 추가" }).click();

  await page.getByLabel("프로젝트 코드").fill("E2E-001");
  await page.getByLabel("프로젝트 이름").fill("시험 프로젝트");
  await page.getByLabel("생성 위치").selectOption({ label: "분석팀" });
  await page.getByRole("button", { name: "프로젝트 생성" }).click();

  const tree = page.getByRole("navigation", { name: "프로젝트 폴더" });
  await expect(tree.getByRole("group", { name: "분석팀" }).getByRole("button", { name: /E2E-001/ })).toBeVisible();

  await tree.getByRole("button", { name: /E2E-001/ }).click();
  const detail = page.getByRole("region", { name: "프로젝트 상세" });
  await detail.getByLabel("폴더").selectOption({ label: "미분류" });
  await detail.getByRole("button", { name: "폴더 이동" }).click();
  await expect(tree.getByRole("group", { name: "미분류" }).getByRole("button", { name: /E2E-001/ })).toBeVisible();
  await expect(detail).toContainText("코드 E2E-001");

  await detail.getByLabel("상태 변경 사유").fill("과제 종료");
  await detail.getByRole("button", { name: "종료" }).click();
  await expect(detail).toContainText("상태 종료");
});

test("권한 화면에서 프로젝트를 목록으로 고른다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await page.getByRole("link", { name: "권한 관리" }).click();
  await page.getByLabel("대상 사용자").selectOption({ index: 1 });
  await page.getByLabel("범위").selectOption("PROJECT");
  await page.getByLabel("프로젝트", { exact: true }).selectOption({ label: "COMMON · 공통 업무" });
  await expect(page.getByRole("checkbox", { name: "노트 열람" })).toBeVisible();
});
