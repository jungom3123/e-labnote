import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs, openScreen } from "./helpers";

test("측정 항목·측정 템플릿을 만들고 버전을 쌓은 뒤 사용 중지한다 (AT-098)", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "템플릿");
  const panel = page.getByRole("region", { name: "측정 템플릿" });
  const items = panel.getByRole("list", { name: "측정 항목 목록" });
  const name = panel.getByLabel("새 측정 항목 이름");

  await name.fill("점도");
  await panel.getByLabel("단위", { exact: true }).fill("cP");
  await panel.getByRole("button", { name: "측정 항목 만들기" }).click();
  // 부분 문자열("RT점도 · cP")과 겹치지 않게 항목 이름이 "점도"인 줄만 센다
  await expect(items.getByRole("listitem").filter({ hasText: /^점도 · cP · 숫자/ })).toHaveCount(1);

  await name.fill(" 점 도 ");
  await panel.getByLabel("단위", { exact: true }).fill(" cp ");
  await expect(panel.getByRole("status")).toContainText("같은 이름과 단위의 항목이 이미 있습니다: 점도 (cP)");
  await expect(panel.getByRole("button", { name: "측정 항목 만들기" })).toBeDisabled();

  // 단위가 다르면 다른 항목이다(O-26)
  await name.fill("점도");
  await panel.getByLabel("단위", { exact: true }).fill("Gardner");
  await panel.getByRole("button", { name: "측정 항목 만들기" }).click();
  await expect(items).toContainText("점도 · Gardner · 숫자");

  await name.fill("외관");
  await panel.getByLabel("단위", { exact: true }).fill("");
  await panel.getByLabel("종류").selectOption("GRADE");
  await panel.getByLabel("등급 선택지", { exact: true }).fill("우수, 양호, 불량");
  await panel.getByRole("button", { name: "측정 항목 만들기" }).click();
  await expect(items).toContainText("외관 · 단위 없음 · 등급: 우수/양호/불량");

  await panel.getByLabel("새 측정 템플릿 이름").fill("코팅 기본");
  await panel.getByRole("button", { name: "측정 템플릿 만들기" }).click();
  const list = panel.getByRole("list", { name: "측정 템플릿 목록" });
  await expect(list).toContainText("코팅 기본 · 버전 없음");
  // 다른 시험이 만든 템플릿이 함께 보일 수 있어 이 템플릿 항목으로 좁힌다
  const mine = list.getByRole("listitem").filter({ hasText: "코팅 기본" });

  await mine.getByRole("button", { name: "새 버전" }).click();
  const editor = panel.getByRole("region", { name: "새 측정 템플릿 버전" });
  await editor.getByLabel("항목 검색").fill("점");
  await editor.getByRole("list", { name: "항목 제안" }).getByRole("button", { name: "점도 (cP)", exact: true }).click();
  await editor.getByLabel("항목 검색").fill("외");
  await editor.getByRole("list", { name: "항목 제안" }).getByRole("button", { name: /^외관/ }).click();
  await editor.getByRole("button", { name: "버전 저장" }).click();
  await expect(list).toContainText("코팅 기본 · 버전 1");

  await mine.getByRole("button", { name: "새 버전" }).click();
  await expect(editor.getByRole("list", { name: "템플릿 항목" })).toContainText("점도");
  await editor.getByRole("button", { name: "아래로" }).first().click();
  await editor.getByRole("button", { name: "버전 저장" }).click();
  await expect(list).toContainText("코팅 기본 · 버전 2");

  await mine.getByRole("button", { name: "펼치기" }).click();
  await expect(list.getByRole("list", { name: "버전 2 항목" }).getByRole("listitem")).toHaveText(["외관", "점도"]);

  await mine.getByRole("button", { name: "사용 중지" }).click();
  await expect(list).toContainText("· 사용 중지");
  await expect(mine.getByRole("button", { name: "새 버전" })).toHaveCount(0);
});
