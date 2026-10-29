import { expect, Page, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { grantAuthorByCode, loginAs, openScreen } from "./helpers";

async function createProject(page: Page, code: string, name: string) {
  await openScreen(page, "프로젝트");
  await page.getByLabel("프로젝트 코드").fill(code);
  await page.getByLabel("프로젝트 이름").fill(name);
  await page.getByRole("button", { name: "프로젝트 생성" }).click();
  await expect(page.getByRole("button", { name: new RegExp(code) })).toBeVisible();
  // 생성자는 Author를 자동으로 받지 않는다(A-47)
  await grantAuthorByCode(page, code);
}

async function addCard(page: Page, projectLabel: string, title: string) {
  await page.getByRole("button", { name: "노트 추가" }).click();
  const fresh = page.getByRole("article").filter({ hasText: "프로젝트를 선택하면" }).last();
  await fresh.getByLabel("프로젝트").selectOption({ label: projectLabel });
  const card = page.getByRole("article", { name: new RegExp(projectLabel.split(" ")[0]) }).last();
  await card.getByLabel("제목", { exact: true }).fill(title);

  return card;
}

test("여러 프로젝트 카드를 독립 저장하고 닫기·날짜 이동·폐기를 구분한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await createProject(page, "DAY-1", "하루 작성 1");
  await createProject(page, "DAY-2", "하루 작성 2");

  await openScreen(page, "노트 쓰기");
  await page.getByLabel("업무일").fill("2026-10-18");

  const a = await addCard(page, "DAY-1 · 하루 작성 1", "합성 결과 정리");
  await expect(a).toContainText("DAY-1-0001");
  // 한 카드의 저장만 실패시켜도 다른 카드는 저장된다
  await page.route(/\/api\/v1\/notes\/[^/]+\/draft$/, async (route) => {
    const req = route.request();

    if (req.method() === "PATCH" && (req.postData() ?? "").includes("분석 의뢰")) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "DEPENDENCY_UNAVAILABLE", message: "일시 장애" } }) });
    } else await route.continue();
  });
  const b = await addCard(page, "DAY-2 · 하루 작성 2", "분석 의뢰");
  await expect(b).toContainText("DAY-2-0001");

  await page.getByRole("button", { name: "전체 저장" }).click();
  await expect(a.getByRole("status")).toHaveText("서버 저장 완료");
  await expect(b.getByRole("status")).toHaveText("저장 실패");
  await expect(page.getByRole("status", { name: "일괄 결과" })).toHaveText("1건 저장, 1건 실패");
  await page.unroute(/\/api\/v1\/notes\/[^/]+\/draft$/);
  await b.getByRole("button", { name: "저장" }).click();
  await expect(b.getByRole("status")).toHaveText("서버 저장 완료");

  // 카드 닫기는 숨기기일 뿐 — 다시 불러오면 돌아온다
  await a.getByRole("button", { name: "닫기" }).click();
  await expect(page.getByRole("article", { name: /DAY-1-0001/ })).toHaveCount(0);
  await page.reload();
  await page.getByLabel("업무일").fill("2026-10-18");
  await expect(page.getByRole("article", { name: /DAY-1-0001/ })).toBeVisible();
  await expect(page.getByRole("article", { name: /DAY-1-0001/ }).getByLabel("제목", { exact: true })).toHaveValue("합성 결과 정리");

  // 날짜 이동은 저장된 업무일을 바꾸지 않는다
  await page.getByLabel("업무일").fill("2026-10-19");
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.getByLabel("업무일").fill("2026-10-18");
  await expect(page.getByRole("article")).toHaveCount(2);

  // 폐기는 사유가 있는 상태 변경
  const card2 = page.getByRole("article", { name: /DAY-2-0001/ });
  await card2.getByRole("button", { name: "폐기" }).click();
  await card2.getByLabel("폐기 사유").fill("중복 작성");
  await card2.getByRole("button", { name: "폐기 확인" }).click();
  await expect(page.getByRole("article", { name: /DAY-2-0001/ })).toHaveCount(0);
  await page.reload();
  await page.getByLabel("업무일").fill("2026-10-18");
  await expect(page.getByRole("article")).toHaveCount(1);
});
