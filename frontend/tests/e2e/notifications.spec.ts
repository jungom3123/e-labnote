import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen, setRoles, submitVia } from "./helpers";

// AT-081 (A-33): 알림 설정 — 배지, 검토 요청은 끌 수 없음. 보기 방식은 없다(A-138).
test("알림 설정으로 메뉴 배지를 바꾸고, 검토 요청 알림은 끌 수 없다", async ({ browser }) => {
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
  const gear = member.getByRole("main").getByRole("button", { name: "설정", exact: true });
  const dialog = member.getByRole("dialog", { name: "알림 설정" });

  // 취소하면 바꾼 값이 남지 않고, 닫히면 설정 버튼으로 포커스가 돌아온다
  await gear.click();
  await expect(dialog.getByLabel("보기 방식")).toHaveCount(0);
  await dialog.getByRole("checkbox", { name: "메뉴에 안 읽은 알림 수 표시" }).uncheck();
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(gear).toBeFocused();
  await gear.click();
  await expect(dialog.getByRole("checkbox", { name: "메뉴에 안 읽은 알림 수 표시" })).toBeChecked();

  await expect(member.getByRole("checkbox", { name: "검토 요청(끌 수 없음)" })).toBeDisabled();
  await expect(member.getByRole("checkbox", { name: "승인", exact: true })).toBeVisible();
  await expect(member.getByRole("checkbox", { name: "반려", exact: true })).toBeVisible();
  await member.getByRole("checkbox", { name: "메뉴에 안 읽은 알림 수 표시" }).uncheck();
  await member.getByRole("button", { name: "설정 저장" }).click();
  await expect(member.getByText("알림 설정을 저장했어요.")).toBeVisible();
  await expect(member.getByRole("region", { name: "보고서", exact: true })).toContainText(`검토 요청 · ${c.draft.display_number}`);

  await openScreen(member, "보고서 찾기"); // 다른 화면으로 가면 배지를 다시 읽는다
  await expect(member.getByRole("button", { name: "알림", exact: true })).toBeVisible();
  await expect(member.getByLabel(/안 읽은 알림/)).toHaveCount(0);

  const muted = await apiCall(member, "PUT", "/notifications/preferences", { muted_kinds: ["REVIEW_REQUESTED"] });
  expect(muted.status).toBe(422);
});

test("알림이 0건이어도 화면이 그려진다", async ({ browser }) => {
  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);

  await member.route(/\/api\/v1\/notifications(\?.*)?$/, (r) => r.request().method() === "GET" ? r.fulfill({ json: { data: [] } }) : r.continue());
  await openScreen(member, "알림");
  await expect(member.getByRole("main").getByRole("button", { name: "설정", exact: true })).toBeVisible(); // 설정을 읽은 뒤에 그려진 상태를 본다
  await expect(member.getByRole("heading", { name: "알림", exact: true })).toBeVisible();
  await expect(member.getByText("알림이 없어요.")).toBeVisible();
});

test("암호 재설정 요청 알림에서 바로 링크를 발급한다", async ({ browser }) => {
  const member = await (await browser.newContext()).newPage();
  await member.goto("/");
  await member.getByRole("button", { name: "암호를 잊었어요" }).click();
  await member.getByLabel("로그인 아이디").fill(E2E_MEMBER.login);
  await member.getByRole("button", { name: "재설정 요청" }).click();
  await expect(member.getByRole("status")).toBeVisible();

  const manager = await (await browser.newContext()).newPage();
  await loginAs(manager, E2E_USER);
  await openScreen(manager, "알림");
  const item = manager.getByRole("listitem").filter({ hasText: `암호 재설정 요청 · ${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
  await expect(item).not.toContainText("처리 필요"); // 처리할 일은 배지 없이, 처리 뒤에만 배지(A-170)
  await item.getByRole("button", { name: "링크 발급" }).click();
  await expect(item.getByLabel("재설정 링크", { exact: true })).toHaveValue(/#\/reset-password\?uid=.+&token=.+/);
  await expect(item).toContainText("이미 처리됨");
});

// A-134(T45-d): 알림 화면 다듬기 — 숫자 배지·읽음 체크박스·묶음 머리 줄
test("알림 화면: h1 옆 배지, 읽음 체크박스, 묶음 머리 줄의 이 묶음 읽음", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const m = (await apiCall(writer, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  await setRoles(writer, E2E_MEMBER.login, { approver: true });

  try {
    for (const title of ["알림 화면 A", "알림 화면 B"]) {
      const c = (await apiCall(writer, "POST", "/notes", { work_date: "2026-07-06" })).json.data;
      const s = (await apiCall(writer, "PATCH", `/notes/${c.note_id}/draft`, { __ifMatch: c.etag, title, result_summary: "결과", no_experiments: true })).json.data;

      await submitVia(writer, c.note_id, s.draft_version, m.id);
    }
  } finally {
    await setRoles(writer, E2E_MEMBER.login, { author: true });
  }

  const member = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await loginAs(member, E2E_MEMBER);

  // 앞선 시험이 바꿔 둔 설정(배지 끔)을 기본으로 되돌린다
  const prefs = (await apiCall(member, "GET", "/notifications/preferences")).json.data;

  await apiCall(member, "PUT", "/notifications/preferences", { ...prefs, show_unread_badge: true, auto_read_processed: false });
  await openScreen(member, "알림");

  const headBadge = member.locator(".page .page-head").getByLabel(/안 읽은 알림 \d+건/);
  const bellBadge = member.locator(".app-header").getByLabel(/안 읽은 알림 \d+건/);
  const count = async (l: typeof headBadge) => Number((await l.textContent())!.trim());

  await expect(headBadge).toBeVisible();
  const before = await count(headBadge);

  expect(before).toBeGreaterThanOrEqual(2);
  expect(await count(bellBadge)).toBe(before);

  // 없어진 것: 안 읽은 수 문단, 묶음 건수 글, 안내 배지, 목록 글머리
  await expect(member.getByText(/^안 읽은 알림 \d+건$/)).toHaveCount(0);
  await expect(member.getByText(/^알림 \d+건/)).toHaveCount(0);
  await expect(member.getByText("안내", { exact: true })).toHaveCount(0);
  expect(await member.locator(".page section ul").first().evaluate((e) => getComputedStyle(e).listStyleType)).toBe("none");

  // AT-183: 보고서 구역의 h2는 `보고서` 하나, 줄 글에 종류·번호·제목·버전, 시각 형식
  const group = member.getByRole("region", { name: "보고서", exact: true });
  const itemA = group.getByRole("listitem").filter({ hasText: "알림 화면 A" });

  await expect(group.getByRole("heading", { level: 2 })).toHaveText("보고서");
  await expect(itemA).toContainText(/검토 요청 · .+ · 알림 화면 A · v1/);
  await expect(itemA.locator("time")).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  expect(await itemA.locator("time").getAttribute("datetime")).toBeTruthy();

  // 이 묶음 읽음: 구역 제목과 같은 줄, 제목보다 오른쪽
  const h = (await group.getByRole("heading", { level: 2 }).boundingBox())!;
  const b = (await group.getByRole("button", { name: "이 묶음 읽음" }).boundingBox())!;

  expect(b.y < h.y + h.height && h.y < b.y + b.height).toBe(true);
  expect(b.x).toBeGreaterThan(h.x + h.width);

  // AT-184: 바로가기 아이콘 — 주소, 이름 = 툴팁, 누르면 안 읽은 수는 그대로
  const open = itemA.getByRole("link", { name: "보고서로 이동" });

  await expect(open).toHaveAttribute("href", /^#\/notes\/[^/]+\/revisions\/[^/]+$/);
  await open.hover();
  await expect(open.getByRole("tooltip")).toHaveText("보고서로 이동");
  expect(await open.locator("svg").innerHTML()).toContain("M14 4h6v6");
  await open.click();
  await expect(member.getByRole("heading", { name: "알림", exact: true })).toHaveCount(0);
  await openScreen(member, "알림");
  await expect(headBadge).toHaveText(new RegExp(`^\\s*${before}$`));

  // 접근할 수 없는 알림에는 바로가기가 없다
  const NOTIFICATIONS = /\/api\/v1\/notifications(\?.*)?$/;

  await member.route(NOTIFICATIONS, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const data = (await (await r.fetch()).json()).data.map((n: { id: string }) => ({ ...n, accessible: false, note_id: null, target_id: null, title: null, display_number: null, revision_no: null }));

    await r.fulfill({ json: { data } });
  });
  await member.reload();
  await expect(member.getByRole("checkbox").first()).toBeVisible();
  await expect(member.getByRole("link", { name: /로 이동$/ })).toHaveCount(0);
  await member.unrouteAll({ behavior: "wait" }); // 아직 응답 중인 가로채기가 끝난 뒤 푼다: 먼저 풀면 fulfill이 'already handled'로 실패한다
  await member.reload();

  // 항목 체크 → 완료 구역으로 옮겨 체크됨·비활성·취소선, 두 배지가 같이 1 줄어든다
  const check = member.getByRole("region", { name: "보고서", exact: true }).getByRole("checkbox").first();

  await expect(check).not.toBeChecked();
  await check.click(); // 서버 값에 묶인 체크라 응답 뒤에 옮겨 간다
  const done = member.getByRole("region", { name: "완료", exact: true });
  const doneItem = done.getByRole("listitem").first();

  await expect(doneItem.getByRole("checkbox")).toBeChecked();
  await expect(doneItem.getByRole("checkbox")).toBeDisabled();
  expect(await doneItem.locator(".check-text").evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe("line-through");
  await expect(headBadge).toHaveText(new RegExp(`^\\s*${before - 1}$`));
  await expect(bellBadge).toHaveText(new RegExp(`^\\s*${before - 1}$`));
  expect(await member.locator(".page section").last().getAttribute("aria-label")).toBe("완료"); // 맨 아래 구역

  // AT-186: 완료된 알림 정리 — 모두 읽음보다 왼쪽, 취소는 그대로, 정리하면 구역·버튼이 사라지고 새로고침해도 없다
  const clear = member.getByRole("button", { name: "완료된 알림 정리" });
  const readAll = member.getByRole("button", { name: "모두 읽음" });

  expect((await clear.boundingBox())!.x).toBeLessThan((await readAll.boundingBox())!.x);
  await clear.click();
  const confirm = member.getByRole("dialog", { name: /^완료된 알림 \d+건을 정리할까요\?$/ });

  await confirm.getByRole("button", { name: "취소" }).click();
  await expect(done).toBeVisible();
  await clear.click();
  await confirm.getByRole("button", { name: "정리" }).click();
  await expect(member.locator(".toast")).toHaveText(/^알림 \d+건을 정리했어요\.$/);
  await expect(done).toHaveCount(0);
  await expect(clear).toHaveCount(0);
  await member.reload();
  await expect(member.getByRole("region", { name: "완료", exact: true })).toHaveCount(0);
  await expect(headBadge).toHaveText(new RegExp(`^\\s*${before - 1}$`)); // 안 읽은 알림은 그대로

  // 이 묶음 읽음은 그 구역만 읽음으로 바꾼다
  await member.getByRole("region", { name: "보고서", exact: true }).getByRole("button", { name: "이 묶음 읽음" }).click();
  await expect(member.getByRole("region", { name: "보고서", exact: true })).toHaveCount(0);
  await expect(member.getByRole("region", { name: "완료", exact: true })).toBeVisible();
});

// AT-196 (A-148, T47): 상단 줄 알림 아이콘은 안 읽은 알림 팝오버를 연다. 서버 응답을 막아 줄 수·순서를 정한다.
type Fake = { id: string; read: boolean };

const fake = (i: number, read: boolean) => ({
  id: `p${i}`, kind: "REVIEW_REQUESTED", created_at: `2026-11-${String(i).padStart(2, "0")}T01:00:00Z`, read, accessible: true,
  target_type: "note_revision", target_id: `r${i}`, note_id: `n${i}`, subject: null, title: `팝 ${i}`, display_number: `PAM-${i}`, revision_no: 1, state: "ACTION_NEEDED", group: "report",
});

test("알림 아이콘은 안 읽은 알림 팝오버를 열고, 체크하면 읽음이 되어 사라진다", async ({ page }) => {
  let items: (Fake & object)[] = [fake(3, false), fake(2, false), fake(1, true)];
  const reads: string[][] = [];

  await page.route("**/api/v1/notifications", (r) => r.fulfill({ json: { data: items } }));
  await page.route("**/api/v1/notifications/summary", (r) => r.fulfill({ json: { data: { unread: items.filter((n) => !n.read).length, show_badge: true } } }));
  await page.route("**/api/v1/notifications/read", async (r) => {
    const ids: string[] = r.request().postDataJSON().ids;

    reads.push(ids);
    items = items.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n));
    await r.fulfill({ json: { data: { updated: ids.length } } });
  });

  await loginAs(page, E2E_USER);
  await page.goto("/#/search");

  const bell = page.getByRole("button", { name: "알림", exact: true });
  const popover = page.getByRole("group", { name: "안 읽은 알림" });
  const header = page.locator(".app-header");

  await expect(header.getByRole("link", { name: "알림", exact: true })).toHaveCount(0); // 머리줄 알림은 링크가 아니라 팝오버 버튼(사이드바 바로 가기의 알림 링크는 따로, A-194)
  await expect(header.getByLabel(/안 읽은 알림 \d+건/)).toHaveText(/2/);
  await bell.click();
  await expect(page).toHaveURL(/#\/search$/);
  await expect(bell).toHaveAttribute("aria-expanded", "true");
  await expect(popover.getByRole("listitem")).toHaveCount(2); // 읽은 알림은 없다
  await expect(popover.getByRole("listitem").first()).toContainText("PAM-3"); // 최신이 위

  // 줄은 두 줄: 시각이 글 아래, 바로가기는 오른쪽 끝
  const line = popover.getByRole("listitem").first();
  const text = (await line.locator(".check-text").boundingBox())!;
  const time = (await line.locator("time").boundingBox())!;
  const open = (await line.getByRole("link", { name: "보고서로 이동" }).boundingBox())!;

  expect(time.y).toBeGreaterThan(text.y);
  expect(open.x).toBeGreaterThan(text.x);
  await expect(line.locator("time")).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);

  // 체크하면 읽음 요청이 그 id로 한 번 가고, 줄과 배지가 줄어든다
  await line.getByRole("checkbox").click(); // check()는 줄이 사라진 뒤 다음 줄을 다시 확인해 실패한다
  await expect(popover.getByRole("listitem")).toHaveCount(1);
  expect(reads).toEqual([["p3"]]);
  await expect(header.getByLabel(/안 읽은 알림 \d+건/)).toHaveText(/1/);

  // 자세히 보기: 팝오버 오른쪽 아래, 누르면 알림 화면으로 가고 닫힌다
  const more = popover.getByRole("link", { name: "자세히 보기" });
  const pb = (await popover.boundingBox())!;
  const mb = (await more.boundingBox())!;

  expect(mb.x + mb.width).toBeGreaterThan(pb.x + pb.width - 40);
  await more.click();
  await expect(page).toHaveURL(/#\/notifications$/);
  await expect(popover).toHaveCount(0);

  // 알림 화면을 열어 둔 채 팝오버에서 체크하면 그 줄이 완료 구역으로 옮겨 간다
  await bell.click();
  await expect(popover.getByRole("listitem")).toHaveCount(1);
  await popover.getByRole("checkbox").click(); // 체크하면 줄이 사라져 check()의 상태 확인이 실패한다
  await expect(page.getByRole("region", { name: "완료", exact: true })).toContainText("PAM-2");
  await expect(popover.getByText("안 읽은 알림이 없어요.")).toBeVisible();

  // Esc는 닫고 알림 버튼으로 포커스, 밖을 누르면 닫힌다
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(bell).toBeFocused();
  await bell.click();
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  await expect(popover).toHaveCount(0);

  // 안 읽은 알림이 12건이면 10건만
  items = Array.from({ length: 12 }, (_, i) => fake(12 - i, false));
  await bell.click();
  await expect(popover.getByRole("listitem")).toHaveCount(10);
});
