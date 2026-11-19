import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen, setRoles, submitVia } from "./helpers";

// AT-081 (A-33): 알림 설정 — 배지, 보기 방식, 검토 요청은 끌 수 없음.
test("알림 설정으로 메뉴 배지와 보기 방식을 바꾸고, 검토 요청 알림은 끌 수 없다", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const m = (await apiCall(writer, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  await setRoles(writer, E2E_MEMBER.login, { approver: true });
  const c = (await apiCall(writer, "POST", "/notes", { work_date: "2026-07-05" })).json.data;

  const s = (await apiCall(writer, "PATCH", `/notes/${c.note_id}/draft`, {
    __ifMatch: c.etag, title: "알림 설정 노트", result_summary: "결과",
    no_experiments: true,
  })).json.data;

  await submitVia(writer, c.note_id, s.draft_version, m.id);

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  await expect(member.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: /^알림/ }).getByLabel(/안 읽은 알림 \d+건/)).toBeVisible();
  await openScreen(member, "알림");

  await expect(member.getByRole("listitem").first()).toBeVisible(); // 목록을 읽은 뒤에 저장한다(저장 뒤 재조회와 겹치지 않게)
  const gear = member.getByRole("button", { name: "설정", exact: true });
  const dialog = member.getByRole("dialog", { name: "알림 설정" });

  // 취소하면 바꾼 값이 남지 않고, 닫히면 설정 버튼으로 포커스가 돌아온다
  await gear.click();
  const before = await dialog.getByLabel("보기 방식").inputValue();

  await dialog.getByLabel("보기 방식").selectOption(before === "TIME" ? "NOTE" : "TIME");
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(gear).toBeFocused();
  await gear.click();
  await expect(dialog.getByLabel("보기 방식")).toHaveValue(before);

  await expect(member.getByRole("checkbox", { name: "검토 요청 알림(끌 수 없음)" })).toBeDisabled();
  await member.getByLabel("보기 방식").selectOption("TIME");
  await member.getByRole("checkbox", { name: "메뉴에 안 읽은 알림 수 표시" }).uncheck();
  await member.getByRole("button", { name: "설정 저장" }).click();
  await expect(member.getByText("알림 설정을 저장했습니다.")).toBeVisible();
  await expect(member.getByRole("region", { name: "시간순 알림" })).toContainText(`${c.draft.display_number} · 검토 요청`);

  await openScreen(member, "보고서 찾기"); // 다른 화면으로 가면 배지를 다시 읽는다
  await expect(member.getByRole("link", { name: "알림", exact: true })).toBeVisible();
  await expect(member.getByLabel(/안 읽은 알림/)).toHaveCount(0);

  const muted = await apiCall(member, "PUT", "/notifications/preferences", { muted_kinds: ["REVIEW_REQUESTED"] });
  expect(muted.status).toBe(422);
});

test("알림이 0건이고 시간순이어도 화면이 그려진다", async ({ browser }) => {
  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  const prefs = (await apiCall(member, "GET", "/notifications/preferences")).json.data;
  const set = await apiCall(member, "PUT", "/notifications/preferences", { ...prefs, grouping: "TIME" });
  expect(set.status).toBe(200);

  try {
    await member.route(/\/api\/v1\/notifications(\?.*)?$/, (r) => r.request().method() === "GET" ? r.fulfill({ json: { data: [] } }) : r.continue());
    await openScreen(member, "알림");
    await expect(member.getByRole("button", { name: "설정", exact: true })).toBeVisible(); // 설정(시간순)을 읽은 뒤에 그려진 상태를 본다
    await expect(member.getByRole("heading", { name: "알림 보기" })).toBeVisible();
    await expect(member.getByText("알림이 없습니다.")).toBeVisible();
  } finally {
    await apiCall(member, "PUT", "/notifications/preferences", { ...prefs, grouping: prefs.grouping });
  }
});

test("암호 재설정 요청 알림에서 바로 링크를 발급한다", async ({ browser }) => {
  const member = await (await browser.newContext()).newPage();
  await member.goto("/");
  await member.getByRole("button", { name: "암호를 잊었어요" }).click();
  await member.getByLabel("로그인명").fill(E2E_MEMBER.login);
  await member.getByRole("button", { name: "재설정 요청" }).click();
  await expect(member.getByRole("status")).toBeVisible();

  const manager = await (await browser.newContext()).newPage();
  await loginAs(manager, E2E_USER);
  await openScreen(manager, "알림");
  const item = manager.getByRole("listitem").filter({ hasText: `암호 재설정 요청 · ${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
  await expect(item).toContainText("처리 필요");
  await item.getByRole("button", { name: "링크 발급" }).click();
  await expect(item.getByLabel("재설정 링크", { exact: true })).toHaveValue(/#\/reset-password\?uid=.+&token=.+/);
  await expect(item).toContainText("이미 처리됨");
});
