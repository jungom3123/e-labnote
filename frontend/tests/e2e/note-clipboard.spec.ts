import { devices, expect, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen, setRoles, submitVia, openShare } from "./helpers";

const cell = (type: string, text: string) => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

const table = (t: string) => ({ type: "table", content: [
  { type: "tableRow", content: [cell("tableHeader", "항목"), cell("tableHeader", t)] },
  { type: "tableRow", content: [cell("tableCell", "점도"), cell("tableCell", "1200")] },
] });

const bodyOf = (tables: number) => ({ type: "doc", content: Array.from({ length: tables }, (_, i) => table(`T${i + 1}`)) });

// 1x1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

/** 제출한 보고서 하나(본문 표 n개)를 만들어 그 보고서 id를 돌려준다. */
async function submitted(page: Page, reviewerId: string, title: string, tables: number): Promise<string> {
  const c = (await apiCall(page, "POST", "/notes", { work_date: "2026-07-04" })).json.data;
  const s = (await apiCall(page, "PATCH", `/notes/${c.note_id}/draft`, { __ifMatch: c.etag, title, result_summary: "점도 1200 cP", no_experiments: true, body_json: bodyOf(tables) })).json.data;

  await submitVia(page, c.note_id, s.draft_version, reviewerId);

  return c.note_id;
}

// T24 / AT-075·AT-076: 링크·텍스트·이미지 모두 여러 노트(1~20). 모바일은 링크만.
test("여러 노트 링크를 한 번에 복사하고, 텍스트·이미지도 여러 노트를 한 번에 복사한다", async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await loginAs(page, E2E_USER);
  const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  await setRoles(page, E2E_MEMBER.login, { approver: true });
  const ids: string[] = [];
  const numbers: string[] = [];

  for (const title of ["클립보드 첫 노트", "클립보드 둘째 노트"]) {
    const c = (await apiCall(page, "POST", "/notes", { work_date: "2026-07-04" })).json.data;

    const s = (await apiCall(page, "PATCH", `/notes/${c.note_id}/draft`, {
      __ifMatch: c.etag, title, result_summary: "점도 1200 cP",
      no_experiments: true, body_json: bodyOf(1),
    })).json.data;

    await submitVia(page, c.note_id, s.draft_version, m.id);
    ids.push(c.note_id);
    numbers.push(c.draft.display_number);
  }

  await openScreen(page, "보고서 찾기");
  await page.getByLabel("검색어").fill("클립보드");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await page.getByRole("checkbox", { name: `${numbers[0]} 링크 선택` }).check();
  await page.getByRole("checkbox", { name: `${numbers[1]} 링크 선택` }).check();
  await page.getByRole("button", { name: "선택한 보고서 링크 복사" }).click();
  await expect(page.getByText("보고서 2개 링크를 복사했어요.")).toBeVisible();
  const links = (await page.evaluate(() => navigator.clipboard.readText())).split(/\r?\n/); // Windows 클립보드는 CRLF
  expect(links.sort()).toEqual(ids.map((id) => `${new URL(page.url()).origin}/#/notes/${id}`).sort());

  // T36(A-89): 선택한 여러 노트를 텍스트·이미지로 한 번에 복사
  await page.getByRole("button", { name: "텍스트 복사" }).click();
  await expect(page.getByText("보고서 2개를 복사했어요.")).toBeVisible();
  const multi = await page.evaluate(() => navigator.clipboard.readText());
  expect(multi).toContain(`${numbers[0]} v1 · 클립보드 첫 노트`);
  expect(multi).toContain(`${numbers[1]} v1 · 클립보드 둘째 노트`);
  await page.getByRole("button", { name: "이미지 복사" }).click();
  // 텍스트 복사의 같은 스낵바 글이 아직 떠 있을 수 있어, 클립보드가 바뀔 때까지 기다린다
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.read()).flatMap((i) => i.types))).toContain("image/png");

  // AT-188(A-142): 네 버튼의 결과는 스낵바(화면 안 status 문단 없음)
  const revId = (await apiCall(page, "GET", `/notes/${ids[0]}/revisions`)).json.data[0].id;

  await page.goto(`/#/notes/${ids[0]}`);
  const toast = page.locator(".toast");
  const origin = new URL(page.url()).origin;

  // 공유 메뉴 안 버튼은 서로 떨어져 있다(붙은 묶음이 아니다)
  await openShare(page);
  const [b1, b2] = await Promise.all(["이 버전 링크 복사", "현재 보고서 링크 복사"].map((name) => page.getByRole("button", { name }).boundingBox()));
  expect(b2!.y - (b1!.y + b1!.height)).toBeGreaterThanOrEqual(8); // 메뉴 안 세로 줄(A-206)
  await openShare(page);
  await page.getByRole("button", { name: "이 버전 링크 복사" }).click();
  await expect(toast).toHaveText("이 버전 링크를 복사했어요.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/#/notes/${ids[0]}/revisions/${revId}`);
  await openShare(page);
  await page.getByRole("button", { name: "현재 보고서 링크 복사" }).click();
  await expect(toast).toHaveText("현재 보고서 링크를 복사했어요.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/#/notes/${ids[0]}`);
  await openShare(page);
  await page.getByRole("button", { name: "텍스트 복사" }).click();
  await expect(toast).toHaveText("텍스트를 복사했어요.");
  await expect(page.locator("main").getByRole("status")).toHaveCount(0);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain(`${numbers[0]} v1 · 클립보드 첫 노트`);
  expect(text).not.toContain("클립보드 둘째 노트");
  const posts: string[] = [];

  page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/notes/clipboard")) posts.push(r.url()); });
  await openShare(page);
  await page.getByRole("button", { name: "이미지 복사" }).click(); // 표 하나 → 창 없이 바로
  await expect(toast).toHaveText("이미지를 복사했어요.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(1);
  const types = await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((i) => i.types));
  expect(types).toContain("image/png");

  // 보고서 찾기의 링크 복사도 스낵바
  await openScreen(page, "보고서 찾기");
  await page.getByLabel("검색어").fill("클립보드");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await page.getByRole("checkbox", { name: `${numbers[0]} 링크 선택` }).check();
  await page.getByRole("button", { name: "선택한 보고서 링크 복사" }).click();
  await expect(toast).toHaveText(/^보고서 \d개 링크를 복사했어요\.$/); // 탭이 앞서 고른 체크를 기억한다

  // 서버: 개정본을 지정하면서 노트가 둘이면 422, 중복 ID도 422
  const both = await apiCall(page, "POST", "/notes/clipboard", { note_ids: ids, format: "TEXT", revision_id: "00000000-0000-4000-8000-000000000000" });
  expect(both.status).toBe(422);
  expect((await apiCall(page, "POST", "/notes/clipboard", { note_ids: [ids[0], ids[0]], format: "TEXT" })).status).toBe(422);

  // 모바일(검토 전용): 텍스트·이미지 복사 버튼이 없고 API도 거부
  const phone = await (await browser.newContext({ ...devices["iPhone 13"] })).newPage();
  await loginAs(phone, E2E_MEMBER);
  await phone.goto(`/#/notes/${ids[0]}`);
  await openShare(phone);
  await expect(phone.getByRole("button", { name: "이 버전 링크 복사" })).toBeVisible();
  await expect(phone.getByRole("button", { name: "텍스트 복사" })).toHaveCount(0);
  await openScreen(phone, "보고서 찾기");
  await expect(phone.getByRole("button", { name: "텍스트 복사" })).toHaveCount(0);
  const blocked = await apiCall(phone, "POST", "/notes/clipboard", { note_ids: [ids[0]], format: "TEXT" });
  expect(blocked.status).toBe(403);
});

// T46-d / AT-189(A-143): 이미지 복사는 본문 표·PNG 첨부를 복사한다. 여럿이면 고르기 창
test("이미지 복사는 표와 첨부 이미지 중 하나를 고르고, 하나면 바로, 없으면 안내만 한다", async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await loginAs(page, E2E_USER);
  const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  await setRoles(page, E2E_MEMBER.login, { approver: true });
  const two = await submitted(page, m.id, "표 둘 보고서", 2);
  const one = await submitted(page, m.id, "표 하나 보고서", 1);
  const none = await submitted(page, m.id, "표 없는 보고서", 0);
  const posts: string[] = [];
  const toast = page.locator(".toast");

  page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/notes/clipboard")) posts.push(r.url()); });

  // 없음: 창 없이 안내만, 서버 호출 없음
  await page.goto(`/#/notes/${none}`);
  await openShare(page);
  await page.getByRole("button", { name: "이미지 복사" }).click();
  await expect(toast).toHaveText("복사할 표나 이미지가 없어요.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(0);

  // 하나: 창 없이 PNG
  await page.goto(`/#/notes/${one}`);
  await openShare(page);
  await page.getByRole("button", { name: "이미지 복사" }).click();
  await expect(toast).toHaveText("이미지를 복사했어요.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((i) => i.types))).toContain("image/png");
  expect(posts).toHaveLength(1);

  // 표 둘: 고르기 창
  await page.goto(`/#/notes/${two}`);
  await openShare(page);
  await page.getByRole("button", { name: "이미지 복사" }).click();
  const dialog = page.getByRole("dialog", { name: "이미지 복사" });

  await expect(dialog.getByRole("radio")).toHaveCount(2);
  await expect(dialog.getByRole("radio", { name: "표 1" })).toBeChecked();
  // 표 그림은 칸 크기로 잘린다(줄 너비의 얇은 띠가 아니다)
  expect((await dialog.locator("img").first().boundingBox())!.height).toBeGreaterThan(40);
  const imgs = dialog.locator("img");
  const i0 = (await imgs.nth(0).boundingBox())!;
  const i1 = (await imgs.nth(1).boundingBox())!;
  const c0 = (await dialog.locator("figcaption").nth(0).boundingBox())!;

  expect(i1.y).toBeGreaterThan(i0.y + i0.height - 1); // 세로 나열
  expect(Math.abs(i0.width - i1.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(c0.x - i0.x)).toBeLessThanOrEqual(1);
  expect(c0.y + c0.height).toBeLessThanOrEqual(i0.y + 1);
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toHaveCount(0);
  expect(posts).toHaveLength(1); // 취소는 호출 없음

  await openShare(page);
  await page.getByRole("button", { name: "이미지 복사" }).click();
  await dialog.getByRole("radio", { name: "표 2" }).check();
  await dialog.getByRole("button", { name: "복사", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(toast).toHaveText("이미지를 복사했어요.");
  expect(posts).toHaveLength(2);
  expect(await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((i) => i.types))).toContain("image/png");

  // PNG 첨부 하나를 더하면 표 1·표 2·이미지 1
  await page.route(/\/api\/v1\/notes\/[^/]+\/revisions\/[^/]+$/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();

    json.data.snapshot.attachments = [{ asset_id: "11111111-1111-4111-8111-111111111111", asset_version_id: "22222222-2222-4222-8222-222222222222", filename: "사진.PNG", sha256: "x", byte_size: PNG.length, caption: "사진" }];
    await route.fulfill({ response: res, json });
  });
  await page.route("**/api/v1/assets/*/versions/*/preview", (route) => route.fulfill({ body: PNG, contentType: "image/png" }));
  await page.reload();
  await openShare(page);
  await page.getByRole("button", { name: "이미지 복사" }).click();
  await expect(dialog.getByRole("radio")).toHaveCount(3);

  for (const name of ["표 1", "표 2", "이미지 1"]) await expect(dialog.getByRole("radio", { name })).toHaveCount(1);
});
