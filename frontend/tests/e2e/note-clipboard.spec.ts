import { devices, expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, submitVia } from "./helpers";

// T24 / AT-075·AT-076: 링크는 여러 노트, 텍스트·이미지는 한 노트씩. 모바일은 링크만.
test("여러 노트 링크를 한 번에 복사하고, 텍스트·이미지는 노트 하나씩 복사한다", async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await loginAs(page, E2E_USER);
  const projectId = (await apiCall(page, "POST", "/projects", { code: "CLP-1", name: "복사" })).json.data.id;
  const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const g = (await apiCall(page, "GET", `/users/${m.id}/permission-grants`)).json.data;
  await apiCall(page, "PUT", `/users/${m.id}/permission-grants`, {
    grants: [...g.grants, ...["notes.review", "notes.read"].map((action) => ({ action, scope_type: "PROJECT", scope_id: projectId, ownership: "ANY" }))],
    expected_authz_epoch: g.authz_epoch, reason: "복사 시험",
  });
  const ids: string[] = [];

  for (const title of ["클립보드 첫 노트", "클립보드 둘째 노트"]) {
    const c = (await apiCall(page, "POST", "/notes", { project_id: projectId, work_date: "2026-07-04" })).json.data;

    const s = (await apiCall(page, "PATCH", `/notes/${c.note_id}/draft`, {
      __ifMatch: c.etag, title, result_summary: "점도 1200 cP",
      primary_experiment_state: "NONE", experiment_none_reason: "NON_EXPERIMENT", primary_formulation_state: "NONE", formulation_none_reason: "NON_EXPERIMENT",
    })).json.data;

    await submitVia(page, c.note_id, s.draft_version, m.id, E2E_USER.password);
    ids.push(c.note_id);
  }

  await page.getByRole("link", { name: "검색" }).click();
  await page.getByLabel("검색어").fill("클립보드");
  await page.getByRole("button", { name: "검색" }).click();
  await page.getByRole("checkbox", { name: "CLP-1-0001 링크 선택" }).check();
  await page.getByRole("checkbox", { name: "CLP-1-0002 링크 선택" }).check();
  await page.getByRole("button", { name: "선택한 노트 링크 복사" }).click();
  await expect(page.getByText("노트 2개 링크를 복사했습니다.")).toBeVisible();
  const links = (await page.evaluate(() => navigator.clipboard.readText())).split(/\r?\n/); // Windows 클립보드는 CRLF
  expect(links.sort()).toEqual(ids.map((id) => `${new URL(page.url()).origin}/#/notes/${id}`).sort());

  await page.goto(`/#/notes/${ids[0]}`);
  await page.getByRole("button", { name: "텍스트 복사" }).click();
  await expect(page.locator("main").getByRole("status")).toHaveText("텍스트를 복사했습니다.");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("CLP-1-0001 v1 · 클립보드 첫 노트");
  expect(text).not.toContain("클립보드 둘째 노트");
  await page.getByRole("button", { name: "이미지 복사" }).click();
  await expect(page.locator("main").getByRole("status")).toHaveText("이미지를 복사했습니다.");
  const types = await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((i) => i.types));
  expect(types).toContain("image/png");

  // 서버도 두 노트를 한 번에 요청하면 거부한다
  const both = await apiCall(page, "POST", "/notes/clipboard", { note_ids: ids, format: "TEXT" });
  expect(both.status).toBe(422);

  // 모바일(검토 전용): 텍스트·이미지 복사 버튼이 없고 API도 거부
  const phone = await (await browser.newContext({ ...devices["iPhone 13"] })).newPage();
  await loginAs(phone, E2E_MEMBER);
  await phone.goto(`/#/notes/${ids[0]}`);
  await expect(phone.getByRole("button", { name: "이 버전 링크 복사" })).toBeVisible();
  await expect(phone.getByRole("button", { name: "텍스트 복사" })).toHaveCount(0);
  const blocked = await apiCall(phone, "POST", "/notes/clipboard", { note_ids: [ids[0]], format: "TEXT" });
  expect(blocked.status).toBe(403);
});
