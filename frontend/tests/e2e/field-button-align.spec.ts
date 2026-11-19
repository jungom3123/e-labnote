import { expect, test, type Locator } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, openScreen } from "./helpers";

// A-125: 라벨 위·입력칸 아래로 쌓인 칸 옆 버튼은 입력칸과 아래쪽 선이 맞는다(오른쪽 위 대각선에 뜨지 않는다)
async function expectSameBottom(field: Locator, button: Locator) {
  const [f, b] = await Promise.all([field.boundingBox(), button.boundingBox()]);

  expect(Math.abs(f!.y + f!.height - (b!.y + b!.height))).toBeLessThanOrEqual(1);
}

test("프로젝트·템플릿 화면에서 입력칸 옆 버튼이 입력칸과 같은 줄 아래쪽에 맞는다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  await openScreen(page, "프로젝트");
  await expectSameBottom(page.getByLabel("새 폴더 이름"), page.getByRole("button", { name: "폴더 추가" }));

  await openScreen(page, "템플릿");
  await expectSameBottom(page.getByLabel("새 템플릿 이름"), page.getByRole("button", { name: "템플릿 만들기", exact: true }));
  await expectSameBottom(page.getByLabel("새 측정 템플릿 이름"), page.getByRole("button", { name: "측정 템플릿 만들기" }));
});
