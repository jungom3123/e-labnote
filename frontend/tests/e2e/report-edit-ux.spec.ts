import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, newReport } from "./helpers";

// A-123: 보고서 편집 탭 이름·머리 버튼 순서·결과 상태 없음·본문 도구 아이콘과 툴팁
test("보고서 편집은 탭 이름이 '보고서 작성'이고 머리 버튼이 목록으로·폐기·임시 저장·제출 순이며 결과 상태 칸이 없다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);

  await expect(page.getByRole("tablist", { name: "열린 화면" }).getByRole("tab", { selected: true })).toHaveText("보고서 작성");
  await expect(card.locator("header .actions").locator("a, button")).toHaveText(["목록으로", "폐기", "임시 저장", "제출"]);
  await expect(card.getByRole("combobox", { name: "결과 상태" })).toHaveCount(0);
});

test("본문 도구는 모두 아이콘 버튼이고 마우스를 올리면 이름 툴팁이 보인다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const tools = card.getByRole("toolbar", { name: "본문 서식" });

  await card.getByRole("textbox", { name: "본문" }).click();
  await tools.getByRole("button", { name: "표 삽입" }).click();

  for (const name of ["소제목", "표 삽입", "행 추가", "열 추가", "행 삭제", "열 삭제", "표 삭제", "셀 병합", "병합 풀기", "서식 지우기"]) {
    const button = tools.getByRole("button", { name, exact: true });

    await expect(button.locator("svg")).toHaveCount(1);
    await button.hover();
    await expect(button.getByRole("tooltip")).toBeVisible();
    await expect(button.getByRole("tooltip")).toHaveText(name);
  }
});
