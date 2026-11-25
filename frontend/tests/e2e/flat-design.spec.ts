import { expect, Locator, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, newReport, setRoles, submitVia, openShare } from "./helpers";

// T38 / AT-150~AT-153: 플랫 디자인(그림자 0·5색), 버튼 위계·간격, 휴대폰 버튼, 설명 툴팁.
const WHITE = "rgb(255, 255, 255)";
const POINT = "rgb(31, 95, 176)";
const DANGER = "rgb(168, 50, 42)";
const TEXT = "rgb(29, 37, 48)";

/** 일치하는 모든 요소의 화면 상자를 문서 순서로 돌려준다. */
async function boxes(loc: Locator) {
  return loc.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
}

async function style(loc: Locator, props: string[]) {
  return loc.evaluate((e, p) => p.map((k) => getComputedStyle(e).getPropertyValue(k)), props);
}

async function noShadows(page: Page, selector: string) {
  const bad = await page.locator(selector).evaluateAll((els) => els.filter((e) => getComputedStyle(e).boxShadow !== "none").length);
  expect(bad, `${selector}의 그림자`).toBe(0);
}

/** 제출된 보고서(노트 열람용)를 만든다. */
async function submittedNote(page: Page) {
  await setRoles(page, E2E_MEMBER.login, { approver: true });

  try {
    const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
    const created = (await apiCall(page, "POST", "/notes", { work_date: "2026-07-02" })).json.data;

    const saved = (await apiCall(page, "PATCH", `/notes/${created.note_id}/draft`, {
      __ifMatch: created.etag, title: "플랫 시험", purpose: "복사 버튼", result_summary: "요약", no_experiments: true,
    })).json.data;

    await submitVia(page, created.note_id, saved.draft_version, m.id);

    return String(created.note_id);
  } finally {
    await setRoles(page, E2E_MEMBER.login, { author: true }); // 다른 시험이 쓰는 구성원 역할을 되돌린다
  }
}

test("AT-150 화면이 플랫이다: 바닥 면 그림자 없음(떠 있는 팝오버만), 흰 바탕, paper 위 흰 면 구역", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await expect(page.locator("body")).toHaveCSS("background-color", WHITE);
  await noShadows(page, ".app-header, button, input, .launcher-tile");

  const card = await newReport(page);
  await noShadows(page, ".note-card, button, input, textarea, .rich-body");
  // 떠 있는 것만 그림자 한 단계(A-190): 모든 화면 팝오버
  await page.getByRole("button", { name: "모든 화면" }).click();
  await expect(page.locator(".all-screens")).not.toHaveCSS("box-shadow", "none");
  await page.keyboard.press("Escape");
  await card.getByRole("button", { name: "제출", exact: true }).click();
  await expect(page.locator(".dialog").first()).toBeVisible();
  await noShadows(page, ".dialog");
  await page.locator(".dialog").getByRole("button", { name: "취소" }).click();

  const pid = (await createProject(page, { code: "FLT1", name: "플랫" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-07-05", title: "플랫 실험" })).json.data;
  await page.goto(`/#/experiments/${exp.id}`);
  const panel = page.locator(".panel").first();
  await expect(panel).toBeVisible();
  expect(await style(panel, ["box-shadow", "border-top-left-radius", "background-color", "border-top-width", "padding-top"])).toEqual(["none", "10px", WHITE, "1px", "24px"]); // 구역 = paper 위 흰 면(A-195)

  for (const route of ["#/reviews", "#/operations"]) {
    await page.goto(`/${route}`);
    await expect(page.getByRole("button", { name: "로그아웃" })).toBeVisible();
    await noShadows(page, ".app-header, button, .panel, .status-card, .notice");
    await expect(page.locator("body")).toHaveCSS("background-color", WHITE);
  }

  await page.goto("/#/");
  const btn = page.getByRole("button", { name: "로그아웃" });
  await btn.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  expect(await style(btn, ["outline-width", "outline-offset"])).toEqual(["2px", "2px"]);
});

test("AT-151 버튼 위계: 주요 하나는 맨 오른쪽, 위험은 따로, 간격 12·24px", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const actions = card.locator("header .actions");
  const submit = actions.getByRole("button", { name: "제출", exact: true });

  await expect(card.locator(".primary:visible")).toHaveCount(1);
  await expect(submit).toHaveClass(/primary/);
  await expect(card.locator("footer")).toHaveCount(0);

  // 머리 순서(A-123·A-128): 목록으로 → 삭제 → 임시 저장 → 제출, 사이는 모두 24px
  const items = actions.locator(":scope > a, :scope > button");
  await expect(items).toHaveText(["목록으로", "삭제", "임시 저장", "제출"]);

  const [list, discard, save, p] = await boxes(items);

  for (const [a, b] of [[list, discard], [discard, save], [save, p]]) expect(b.left - a.right).toBeCloseTo(24, 0);

  // 위계별 색(명세 3.5, A-123: 목록으로는 면 없는 테두리 상자, 임시 저장은 포인트 옅은 면).
  // 새 보고서 버튼(제목 줄 오른쪽, A-202)을 누른 마우스가 같은 자리의 제출 위에 남아 hover 색이 되지 않게 치운다
  await page.mouse.move(0, 0);
  expect(await style(submit, ["background-color", "color"])).toEqual([POINT, WHITE]);
  expect(await style(actions.getByRole("link", { name: "목록으로" }), ["background-color", "color", "border-top-width"])).toEqual(["rgba(0, 0, 0, 0)", TEXT, "1px"]);
  const [tonalBg, tonalText] = await style(actions.getByRole("button", { name: "임시 저장" }), ["background-color", "color"]);
  expect([tonalBg === WHITE, tonalText]).toEqual([false, POINT]);
  expect(await style(actions.getByRole("button", { name: "삭제" }), ["background-color", "color", "border-top-color"])).toEqual([WHITE, DANGER, DANGER]);

  // 노트 열람: 복사 4개는 한 묶음의 테두리 버튼
  const noteId = await submittedNote(page);
  await page.goto(`/#/notes/${noteId}`);
  await openShare(page); // 복사 4개는 머리의 공유 메뉴 안(A-206)
  const copy = page.locator(".share-menu > .group");
  await expect(copy.locator("button:not(.hint)")).toHaveCount(4);

  for (const name of ["이 버전 링크 복사", "현재 보고서 링크 복사", "텍스트 복사", "이미지 복사"]) {
    expect(await style(copy.getByRole("button", { name }), ["background-color", "border-top-width"])).toEqual([WHITE, "1px"]);
  }

  // 실험: 주요 버튼 이름 `제출`, 폐기 확인의 마지막 버튼은 위험 채움
  const pid = (await createProject(page, { code: "FLT2", name: "플랫2" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-07-06", title: "위계" })).json.data;
  await page.goto(`/#/experiments/${exp.id}`);
  await expect(page.locator(".page-head .actions .primary")).toHaveText("제출");
  await page.getByRole("button", { name: "초안 폐기" }).click();
  const confirm = page.getByRole("dialog", { name: "초안을 폐기할까요?" });
  await confirm.getByLabel("폐기 사유").fill("시험");
  expect(await style(confirm.getByRole("button", { name: "폐기" }), ["background-color", "color"])).toEqual([DANGER, WHITE]);
});

test("AT-152 휴대폰에서 복사 버튼이 한 줄이고 화면 안에 있다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const noteId = await submittedNote(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/#/notes/${noteId}`);
  await openShare(page);
  const group = page.locator(".share-menu > .group");

  for (const name of ["이 버전 링크 복사", "현재 보고서 링크 복사", "텍스트 복사", "이미지 복사"]) {
    const b = group.getByRole("button", { name });
    await expect(b).toBeVisible();
    const [r] = await boxes(b);
    expect(r.height, name).toBeGreaterThanOrEqual(44);
    expect(r.height, name).toBeLessThanOrEqual(48);
    expect(r.left, name).toBeGreaterThanOrEqual(0);
    expect(r.right, name).toBeLessThanOrEqual(375);
    await expect(b).toHaveCSS("white-space", "nowrap");
  }

  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("AT-153 설명 툴팁: 포커스·Esc·hover, 낭독 설명, 휴대폰에서 화면 안", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const noteId = await submittedNote(page);
  await page.goto(`/#/notes/${noteId}`);
  await openShare(page);
  const text = "링크를 받아도 권한이 생기지 않아요.";
  const hint = page.locator(".share-menu > .group").locator(".hint");
  const tip = page.getByRole("tooltip", { name: text });

  await expect(page.getByText(text)).toBeHidden();
  await expect(hint).toHaveAccessibleDescription(text);
  await expect(hint).toHaveAccessibleName("정보"); // 덧붙이는 정보는 i 아이콘(A-149)

  await hint.focus();
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(hint).toBeFocused();

  await hint.hover();
  await expect(tip).toBeVisible();
  await tip.hover(); // 설명 위로 옮겨도 열려 있다(WCAG 1.4.13)
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape"); // hover로 연 것도 Esc로 닫힌다
  await expect(tip).toBeHidden();

  await page.setViewportSize({ width: 375, height: 800 });
  await page.mouse.move(0, 0);
  await hint.blur();
  await hint.focus();
  await expect(tip).toBeVisible();
  const [r] = await boxes(tip);
  expect(r.left).toBeGreaterThanOrEqual(0);
  expect(r.right).toBeLessThanOrEqual(375);
});

/** 보이는 버튼 가운데 글자가 잘린(줄임표) 것의 이름. */
async function clippedButtons(page: Page) {
  return page.locator("button:visible").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 && !e.matches("[aria-controls=notification-popover]")).map((e) => e.textContent));
}

test("AT-152 휴대폰에서 검색 결과의 복사 버튼과 노트 열람 화면이 잘리지 않고 넘치지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const noteId = await submittedNote(page);

  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/#/notes/${noteId}`);
    await openShare(page);
    await expect(page.getByRole("button", { name: "이미지 복사" })).toBeVisible();
    expect(await clippedButtons(page), `노트 @ ${width}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `노트 @ ${width}`).toBeLessThanOrEqual(1);
  }

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#/search");
  await page.getByLabel("검색어").fill("플랫 시험");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await expect(page.getByRole("button", { name: "선택한 보고서 링크 복사" })).toBeVisible();
  expect(await clippedButtons(page)).toEqual([]);
});
