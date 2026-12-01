import { expect, Page, type Locator } from "@playwright/test";
import type { JsonBody } from "../../src/api/client";

/** 머리줄 보기 메뉴(A-192)를 연다(이미 열렸으면 그대로). 분할·배율 버튼은 이 안에 있다. */
export async function openView(page: Page) {
  const b = page.getByRole("button", { name: "보기", exact: true });

  if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
}

/** 프로젝트 화면의 입력 창(A-209)을 연다: 제목 줄 `새 프로젝트`·`폴더 추가` → 창. 창을 돌려준다 */
export async function openProjectDialog(page: Page, which: "새 프로젝트" | "폴더 추가") {
  const dialog = page.getByRole("dialog", { name: which });

  if (!(await dialog.count())) await page.locator(".page-head").getByRole("button", { name: which, exact: true }).click();

  return dialog;
}

/** 사용자·권한 화면에서 그 사람의 편집 창(A-210)을 열고 역할 구역을 돌려준다(이미 열렸으면 그대로) */
export async function openUser(page: Page, name: string) {
  const card = page.getByRole("region", { name: `${name} 역할` });

  if (!(await card.count())) await page.getByRole("button", { name: `${name} 편집`, exact: true }).click();

  return card;
}

/** 사용자·권한 화면의 계정 추가 창(A-210)을 연다 */
export async function openAddUser(page: Page) {
  const dialog = page.getByRole("dialog", { name: /^계정 추가/ });

  if (!(await dialog.count())) await page.locator(".page-head").getByRole("button", { name: "계정 추가", exact: true }).click();

  return dialog;
}

/** 보고서 열람 머리의 공유 메뉴(A-206)를 연다(이미 열렸으면 그대로). 복사 4개는 이 안에 있다. */
export async function openShare(page: Page) {
  const b = page.getByRole("button", { name: "공유", exact: true });

  if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
}

export async function loginAs(page: Page, user: { login: string; password: string }) {
  await page.goto("/");
  await page.getByLabel("로그인 아이디").fill(user.login);
  await page.getByLabel("암호").fill(user.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await page.locator(".app-header").waitFor();
}

/** 화면 밖 준비 작업: 같은 세션·CSRF로 API를 호출한다. */
export async function apiCall(page: Page, method: string, path: string, body?: JsonBody) {
  // 브라우저로 넘기기 전에 직렬화한다. __ifMatch는 본문이 아니라 If-Match 헤더로 보낸다.
  const ifMatch = body?.__ifMatch ? String(body.__ifMatch) : null;
  const payload = body ? JSON.stringify(body, (k, v) => (k === "__ifMatch" ? undefined : v)) : null;

  return page.evaluate(
    async ({ method, path, ifMatch, payload }) => {
      await fetch("/api/v1/auth/csrf");
      const csrf = document.cookie.split("; ").find((c) => c.startsWith("csrftoken="))!.split("=")[1];
      const headers = new Headers({ "Content-Type": "application/json", "X-CSRFToken": csrf, "Idempotency-Key": crypto.randomUUID() });

      if (ifMatch) headers.set("If-Match", ifMatch);

      const init: RequestInit = { method, headers };

      if (method !== "GET") init.body = payload; // GET에는 본문을 실을 수 없다

      const res = await fetch(`/api/v1${path}`, init);

      return { status: res.status, json: await res.json().catch(() => null) };
    },
    { method, path, ifMatch, payload },
  );
}

export async function submitVia(page: Page, noteId: string, version: number, reviewerId: string) {
  const res = await apiCall(page, "POST", `/notes/${noteId}/submissions`, {
    expected_draft_version: version, reviewer_id: reviewerId,
  });

  expect(res.status).toBe(201);
}

export async function decideVia(page: Page, prefix: string, decision: "APPROVE" | "RETURN") {
  const inbox = (await apiCall(page, "GET", "/reviews")).json.data;
  const item = inbox.find((i: { display_number: string }) => i.display_number.startsWith(prefix));

  const res = await apiCall(page, "POST", `/reviews/${item.id}/decisions`, {
    expected_review_version: item.row_version, target_revision_id: item.revision_id, decision, reason: decision === "RETURN" ? "근거 보완" : "",
  });

  expect(res.status).toBe(200);
}

/** 보고서 목록에서 `새 보고서`를 눌러 편집 화면을 열고 그 카드(article)를 돌려준다(T32). 프로젝트는 필요 없다. */
export async function newReport(page: Page) {
  await page.goto("/#/daily");
  await page.getByRole("button", { name: "새 보고서" }).click();
  await page.waitForURL(/#\/reports\//);
  const card = page.getByRole("article", { name: /^보고서 / });
  await expect(card).toBeVisible();

  return card;
}

/** 본문에 앱 주소를 붙여 넣는다(시스템 클립보드 권한 없이 paste 이벤트를 보낸다). 멘션 칩이 된다(FR-035). */
export async function pasteIntoBody(page: Page, card: Locator, text: string) {
  await card.getByRole("textbox", { name: "본문" }).click();
  await page.keyboard.press("Control+End");
  // 편집기는 selectionchange(다음 작업)에서 커서를 읽는다. 바로 붙여넣으면 옛 커서 자리에 들어간다(CI에서 재현)
  await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  await page.evaluate((t) => {
    const data = new DataTransfer();

    data.setData("text/plain", t);
    document.activeElement?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

/** 제출한 실험을 본문에 멘션해 포함한 실험에 넣는다(A-219). 저장되어 목록에 뜰 때까지 기다린다. */
export async function mentionExperiment(page: Page, card: Locator, exp: { id: string; code: string }) {
  await pasteIntoBody(page, card, `#/experiments/${exp.id}`);
  await expect(card.getByRole("textbox", { name: "본문" }).locator("a.mention").last()).toBeVisible();
  await expect(card.getByRole("region", { name: "포함한 실험" })).toContainText(exp.code);
}

/** 포함한 실험의 `발췌`로 발췌 창을 연다. */
export async function openExcerpt(page: Page, card: Locator, code: string) {
  await card.getByRole("region", { name: "포함한 실험" }).getByRole("button", { name: `${code} 발췌` }).click();

  return page.getByRole("dialog", { name: "실험 내용 발췌" });
}

/** 화면 이동: 2단계면 "모든 화면" 팝오버를 열고, 홈이면 홈 그리드에서 바로 링크를 누른다. */
export async function openScreen(page: Page, label: string | RegExp) {
  const button = page.getByRole("button", { name: "모든 화면" });
  const grid = page.getByRole("navigation", { name: "모든 화면" });

  // 홈인지는 주소로 정한다. 보이는 것으로 정하면, 홈 타일을 누른 직후 아직 지워지지 않은 홈 그리드를 팝오버로 착각한다
  if (!/\/(#\/?)?$/.test(page.url())) await button.click();

  // 방금 받은 권한(프로젝트 생성 등)으로 아직 흐린 타일일 수 있다. 앱이 누를 때 권한을 다시 읽어 열므로
  // 흐린 타일만 force로 누른다(aria-disabled는 Playwright가 사용 불가로 보아 기다림, A-46)
  const link = grid.getByRole("link", { name: label });

  await link.click({ force: (await link.getAttribute("aria-disabled")) === "true" });
}

type RolePatch = { manager?: boolean; approver?: boolean; author?: boolean };

/** Manager 세션으로 대상 사용자의 역할을 바꾼다. Manager·Approver·Author는 모두 시스템 전체 역할이다(T35). */
export async function setRoles(page: Page, login: string, patch: RolePatch) {
  const view = (await apiCall(page, "GET", "/roles")).json.data;
  const u = view.users.find((x: { login_name: string }) => x.login_name === login);

  // Author와 Approver는 배타적이다: 한쪽을 켜면 다른 쪽을 끈다. 둘 다 끄는 요청은 Author로 둔다.
  const approver = patch.approver ?? (patch.author === undefined ? u.approver : !patch.author);

  const res = await apiCall(page, "PUT", `/users/${u.id}/roles`, {
    manager: patch.manager ?? u.manager,
    approver,
    author: !approver,
    expected_authz_epoch: u.authz_epoch, reason: "시험 준비",
  });

  expect(res.status).toBe(200);
}

/** API로 티켓을 만든다(T54): 프로젝트의 '시험 업무' 세부 업무 아래, 대표 담당자는 로그인한 사람. */
export async function createTicket(page: Page, projectId: string, body: JsonBody) {
  const areas = (await apiCall(page, "GET", `/tickets/areas?project=${projectId}`)).json.data;
  const found = areas.find((a: { name: string }) => a.name === "시험 업무");
  const areaId = found ? found.id : (await apiCall(page, "POST", "/tickets/areas", { project_id: projectId, name: "시험 업무" })).json.data.id;
  const me = (await apiCall(page, "GET", "/me")).json.data;

  return apiCall(page, "POST", "/tickets", { work_area_id: areaId, assignee_id: me.id, ...body });
}

/** API로 프로젝트를 만든다. 프로젝트 생성은 역할을 주지 않는다. */
export async function createProject(page: Page, body: JsonBody) {
  return apiCall(page, "POST", "/projects", body);
}
