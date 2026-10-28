import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openMenu, submitVia } from "./helpers";

test("분류 버튼을 누르면 메뉴가 열리고 다시 누르거나 Esc로 닫힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const button = page.getByRole("button", { name: "자료" });
  const panel = page.getByRole("navigation", { name: "자료 메뉴" });

  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toHaveCount(0);

  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByText("실험 자료는")).toBeVisible();
  await expect(panel.getByRole("link", { name: "측정 결과 모아 보기" })).toBeVisible();

  // 다른 분류를 누르면 하나만 열려 있다
  await page.getByRole("button", { name: "기록" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "기록 메뉴" })).toBeVisible();

  await button.click();
  await button.click();
  await expect(panel).toHaveCount(0);

  // 패널 안 링크에 포커스가 있을 때 Esc → 버튼으로 돌아온다
  await button.click();
  await panel.getByRole("link").first().focus();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(button).toBeFocused();

  // 키보드 순서: 버튼 다음 Tab은 그 패널의 첫 링크, 메뉴 밖으로 나가면 닫힌다
  await button.click();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("link").first()).toBeFocused();
  await page.getByRole("button", { name: "로그아웃" }).focus();
  await expect(panel).toHaveCount(0);

  await button.click();
  await page.mouse.click(10, 500); // 메뉴 바깥
  await expect(panel).toHaveCount(0);
});

test("메뉴로 이동하면 닫히고 현재 화면에 aria-current가 붙는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openMenu(page, "자료", "측정 결과 모아 보기");
  await expect(page).toHaveURL(/#\/analytics$/);
  await expect(page.getByRole("navigation", { name: "자료 메뉴" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "자료" })).toHaveAttribute("data-current", "true");

  await page.getByRole("button", { name: "자료" }).click();
  const here = page.getByRole("navigation", { name: "자료 메뉴" }).getByRole("link", { name: "측정 결과 모아 보기" });
  await expect(here).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "프로젝트 관리하기" })).not.toHaveAttribute("aria-current", "page");

  // 현재 화면 링크를 다시 눌러도 닫힌다
  await here.click();
  await expect(page.getByRole("navigation", { name: "자료 메뉴" })).toHaveCount(0);
});

test("안 읽은 알림 수는 메뉴를 열지 않아도 검토 버튼에 보인다", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const projectId = (await apiCall(writer, "POST", "/projects", { code: "HM-1", name: "메뉴 배지" })).json.data.id;
  const m = (await apiCall(writer, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const g = (await apiCall(writer, "GET", `/users/${m.id}/permission-grants`)).json.data;

  await apiCall(writer, "PUT", `/users/${m.id}/permission-grants`, {
    grants: [...g.grants, ...["notes.review", "notes.read"].map((action) => ({ action, scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" }))],
    expected_authz_epoch: g.authz_epoch, reason: "메뉴 배지 시험",
  });

  const c = (await apiCall(writer, "POST", "/notes", { project_id: projectId, work_date: "2026-07-06" })).json.data;

  const s = (await apiCall(writer, "PATCH", `/notes/${c.note_id}/draft`, {
    __ifMatch: c.etag, title: "메뉴 배지 노트", result_summary: "결과",
    primary_experiment_state: "NONE", experiment_none_reason: "NON_EXPERIMENT", primary_formulation_state: "NONE", formulation_none_reason: "NON_EXPERIMENT",
  })).json.data;

  await submitVia(writer, c.note_id, s.draft_version, m.id, E2E_USER.password);

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  await apiCall(member, "PUT", "/notifications/preferences", { show_unread_badge: true });
  await member.reload();

  const review = member.getByRole("button", { name: /^검토/ });
  await expect(review.getByLabel(/안 읽은 알림 \d+건/)).toBeVisible();
  await expect(member.getByRole("navigation", { name: "검토 메뉴" })).toHaveCount(0);

  await review.click();
  const item = member.getByRole("navigation", { name: "검토 메뉴" }).getByRole("link", { name: /알림 보기/ });
  await expect(item.getByLabel(/안 읽은 알림 \d+건/)).toBeVisible();
});
