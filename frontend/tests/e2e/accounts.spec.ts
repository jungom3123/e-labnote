import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { loginAs } from "./helpers";

// 합성 계정 전용 값
const NEW_LOGIN = "e2e-newcomer";
const FIRST = "synthetic-First-pass-2026";
const SECOND = "synthetic-Second-pass-2026";
const THIRD = "synthetic-Third-pass-2026";

test("관리자가 계정을 만들고 링크로 암호를 정한 뒤, 본인이 암호를 바꾸고 재설정을 요청한다", async ({ browser }) => {
  const admin = await (await browser.newContext()).newPage();
  await loginAs(admin, E2E_USER);
  await admin.getByRole("link", { name: "사용자", exact: true }).click();
  const form = admin.getByRole("form", { name: "새 사용자" });
  await form.getByLabel("로그인명").fill(NEW_LOGIN);
  await form.getByLabel("표시 이름").fill("새 연구원");
  await form.getByRole("button", { name: "계정 만들기" }).click();
  const url = await admin.getByRole("region", { name: "암호 설정 링크" }).getByLabel("링크").inputValue();
  const row = admin.getByRole("row", { name: new RegExp(NEW_LOGIN) });
  await expect(row).toContainText("암호 설정 대기");

  // 새 사용자: 링크로 암호 정하기(로그인 없이)
  const user = await (await browser.newContext()).newPage();
  await user.goto(url);
  await user.getByLabel("새 암호", { exact: true }).fill(FIRST);
  await user.getByLabel("새 암호 확인").fill(FIRST);
  await user.getByRole("button", { name: "암호 저장" }).click();
  await expect(user.getByRole("heading", { name: "암호를 정했습니다" })).toBeVisible();
  expect(user.url()).not.toContain("token=");

  // 같은 링크는 다시 못 쓴다
  const again = await (await browser.newContext()).newPage();
  await again.goto(url);
  await again.getByLabel("새 암호", { exact: true }).fill(SECOND);
  await again.getByLabel("새 암호 확인").fill(SECOND);
  await again.getByRole("button", { name: "암호 저장" }).click();
  await expect(again.getByRole("alert")).toContainText("이미 사용");

  // 로그인 → 본인 암호 변경
  await loginAs(user, { login: NEW_LOGIN, password: FIRST });
  await user.getByRole("link", { name: "새 연구원님" }).click();
  const change = user.getByRole("form", { name: "암호 변경" });
  await change.getByLabel("현재 암호").fill(FIRST);
  await change.getByLabel("새 암호", { exact: true }).fill(SECOND);
  await change.getByLabel("새 암호 확인").fill(SECOND);
  await change.getByRole("button", { name: "암호 바꾸기" }).click();
  await expect(change.getByRole("status")).toContainText("바꿨습니다");
  await admin.reload();
  await expect(admin.getByRole("row", { name: new RegExp(NEW_LOGIN) })).toContainText("사용 중");

  // 암호를 잊음 → 관리자 화면에 요청 표시 → 재설정 링크
  const lost = await (await browser.newContext()).newPage();
  await lost.goto("/");
  await lost.getByLabel("로그인명").fill(NEW_LOGIN);
  await lost.getByRole("button", { name: "암호를 잊었어요" }).click();
  await expect(lost.getByRole("status")).toContainText("관리자에게");
  await admin.reload();
  const target = admin.getByRole("row", { name: new RegExp(NEW_LOGIN) });
  await expect(target).toContainText("재설정 요청됨");
  await target.getByRole("button", { name: "재설정 링크" }).click();
  const reset = await admin.getByRole("region", { name: "암호 설정 링크" }).getByLabel("링크").inputValue();
  await lost.goto(reset);
  await lost.getByLabel("새 암호", { exact: true }).fill(THIRD);
  await lost.getByLabel("새 암호 확인").fill(THIRD);
  await lost.getByRole("button", { name: "암호 저장" }).click();
  await expect(lost.getByRole("heading", { name: "암호를 정했습니다" })).toBeVisible();
  await loginAs(lost, { login: NEW_LOGIN, password: THIRD });
});
