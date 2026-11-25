import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { loginAs, newReport, openScreen, setRoles } from "./helpers";

test("제출 → 지정 검토자 승인 → 정정 시작까지 같은 노트 ID로 이어진다", async ({ browser }) => {
  const writerPage = await (await browser.newContext()).newPage();
  await loginAs(writerPage, E2E_USER);

  // 준비: 구성원에게 검토 권한 부여
  await setRoles(writerPage, E2E_MEMBER.login, { approver: true });

  // 작성
  const card = await newReport(writerPage);
  const no = (await card.getAttribute("aria-label"))!.replace("보고서 ", "") /* 번호는 h1이 아니라 경로 줄(A-203) */;
  await card.getByLabel("제목", { exact: true }).fill("점도 측정 결과");
  await card.getByRole("checkbox", { name: "실험 없음" }).check();
  await card.getByLabel("결과 요약").fill("1200 cP");

  // 제출: 필수 확인·검토자(암호 재확인 없음, A-101)
  await card.getByRole("button", { name: "제출" }).click();
  const dialog = writerPage.getByRole("dialog", { name: "제출 확인" });
  await expect(dialog.getByLabel("암호 재확인")).toHaveCount(0);
  await expect(dialog).toContainText(no);
  await dialog.getByLabel("검토자").selectOption({ label: `${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
  await dialog.getByRole("button", { name: "제출", exact: true }).click();
  await expect(card).toContainText("제출됨 · v1 검토 대기");
  await expect(card.getByLabel("제목", { exact: true })).toHaveCount(0); // 제출본은 직접 수정하지 않는다

  // 검토
  const reviewerPage = await (await browser.newContext()).newPage();
  await loginAs(reviewerPage, E2E_MEMBER);
  await openScreen(reviewerPage, "검토하기");
  await expect(reviewerPage.getByRole("button", { name: `${no} · 점도 측정 결과_V1`, exact: true })).toBeVisible(); // AT-190: 제목은 한 번
  await reviewerPage.getByRole("button", { name: new RegExp(`${no} .*V1`) }).click();
  const review = reviewerPage.getByRole("region", { name: "검토 대상" });
  await expect(review).toContainText("점도 측정 결과");
  await expect(review).toContainText("1200 cP");
  await expect(review.getByLabel("암호 재확인")).toHaveCount(0);
  await review.getByRole("button", { name: "승인" }).click();
  await expect(reviewerPage.getByRole("status", { name: "검토 결과" })).toHaveText("승인했어요.");

  // 작성자: 확정 확인 후 정정 시작
  await writerPage.reload();
  const finalCard = writerPage.getByRole("article", { name: `보고서 ${no}` });
  await expect(finalCard).toContainText("확정 v1");
  await openScreen(writerPage, "알림");
  const group = writerPage.getByRole("region", { name: "보고서", exact: true });
  await expect(group).toContainText(`승인 · ${no} · 점도 측정 결과 · v1`);
  await group.getByRole("button", { name: "이 묶음 읽음" }).click();
  await expect(writerPage.getByRole("region", { name: "완료", exact: true })).toContainText(`승인 · ${no} · 점도 측정 결과 · v1`);
  await openScreen(writerPage, "내 보고서");
  await writerPage.getByRole("link", { name: `${no} 정정` }).click();
  await finalCard.getByRole("button", { name: "정정", exact: true }).click();
  const amend = writerPage.getByRole("dialog", { name: "확정된 보고서를 정정할까요?" });

  await amend.getByLabel("정정 사유").fill("단위 표기 정정");
  await amend.getByRole("button", { name: "정정 시작" }).click();
  await expect(finalCard).toContainText("정정 작성 중 · 기존 v1 확정");
  await expect(finalCard.getByLabel("제목", { exact: true })).toHaveValue("점도 측정 결과");
});
