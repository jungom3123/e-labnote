import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openMenu } from "./helpers";

const DAY = "2026-08-01";

test("제출 → 지정 검토자 승인 → 정정 시작까지 같은 노트 ID로 이어진다", async ({ browser }) => {
  const writerPage = await (await browser.newContext()).newPage();
  await loginAs(writerPage, E2E_USER);

  // 준비: 프로젝트 생성, 구성원에게 검토 권한 부여
  const created = await apiCall(writerPage, "POST", "/projects", { code: "REV-1", name: "검토 흐름" });
  const projectId = created.json.data.id;
  const users = (await apiCall(writerPage, "GET", "/users")).json.data;
  const member = users.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const grants = await apiCall(writerPage, "GET", `/users/${member.id}/permission-grants`);

  const put = await apiCall(writerPage, "PUT", `/users/${member.id}/permission-grants`, {
    grants: [...grants.json.data.grants,
      { action: "notes.review", scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" },
      { action: "notes.read", scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" }],
    expected_authz_epoch: grants.json.data.authz_epoch, reason: "검토자 지정",
  });

  expect(put.status).toBe(200);

  // 작성
  await writerPage.reload();
  await writerPage.getByLabel("업무일").fill(DAY);
  await writerPage.getByRole("button", { name: "노트 추가" }).click();
  await writerPage.getByRole("article", { name: "새 노트" }).getByLabel("프로젝트").selectOption({ label: "REV-1 · 검토 흐름" });
  const card = writerPage.getByRole("article", { name: /REV-1-0001/ });
  await card.getByLabel("제목", { exact: true }).fill("점도 측정 결과");
  await card.getByLabel("실험번호").selectOption("NONE");
  await card.getByLabel("배합번호").selectOption("NONE");
  await card.getByLabel("결과 요약").fill("1200 cP");

  // 제출: 필수 확인·검토자·재인증
  await card.getByRole("button", { name: "제출" }).click();
  const dialog = writerPage.getByRole("dialog", { name: "제출 확인" });
  await expect(dialog).toContainText("이 버전의 기록과 첨부를 확인하고 제출합니다");
  await expect(dialog).toContainText("REV-1-0001");
  await dialog.getByLabel("검토자").selectOption({ label: `${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
  await dialog.getByLabel("암호 재확인").fill("wrong-password");
  await dialog.getByRole("button", { name: "확인하고 제출" }).click();
  await expect(dialog.getByRole("alert")).toContainText("로그인 정보를 확인하세요");
  await dialog.getByLabel("암호 재확인").fill(E2E_USER.password);
  await dialog.getByRole("button", { name: "확인하고 제출" }).click();
  await expect(card).toContainText("제출됨 · v1 검토 대기");
  await expect(card.getByLabel("제목", { exact: true })).toHaveCount(0); // 제출본은 직접 수정하지 않는다

  // 검토
  const reviewerPage = await (await browser.newContext()).newPage();
  await loginAs(reviewerPage, E2E_MEMBER);
  await openMenu(reviewerPage, "검토", "검토하기");
  await reviewerPage.getByRole("button", { name: /REV-1-0001 v1/ }).click();
  const review = reviewerPage.getByRole("region", { name: "검토 대상" });
  await expect(review).toContainText("점도 측정 결과");
  await expect(review).toContainText("1200 cP");
  await expect(review).toContainText("이 버전을 검토했습니다");
  await review.getByLabel("암호 재확인").fill(E2E_MEMBER.password);
  await review.getByRole("button", { name: "승인" }).click();
  await expect(reviewerPage.getByRole("status", { name: "검토 결과" })).toHaveText("승인했습니다.");

  // 작성자: 확정 확인 후 정정 시작
  await writerPage.reload();
  await writerPage.getByLabel("업무일").fill(DAY);
  const finalCard = writerPage.getByRole("article", { name: /REV-1-0001/ });
  await expect(finalCard).toContainText("확정 v1");
  await openMenu(writerPage, "검토", "알림 보기");
  const group = writerPage.getByRole("region", { name: "REV-1-0001 알림" });
  await expect(group).toContainText("REV-1-0001 · 점도 측정 결과");
  await expect(group).toContainText("승인 · v1");
  await group.getByRole("button", { name: "이 묶음 읽음" }).click();
  await expect(group.getByRole("button", { name: "이 묶음 읽음" })).toHaveCount(0);
  await openMenu(writerPage, "기록", "노트 쓰기");
  await writerPage.getByLabel("업무일").fill(DAY);
  await finalCard.getByLabel("정정 사유").fill("단위 표기 정정");
  await finalCard.getByRole("button", { name: "정정 시작" }).click();
  await expect(finalCard).toContainText("정정 작성 중 · 기존 v1 확정");
  await expect(finalCard.getByLabel("제목", { exact: true })).toHaveValue("점도 측정 결과");
});
