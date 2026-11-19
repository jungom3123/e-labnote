import { devices, expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen, setRoles, submitVia } from "./helpers";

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
      no_experiments: true,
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
  await expect(page.getByText("보고서 2개 링크를 복사했습니다.")).toBeVisible();
  const links = (await page.evaluate(() => navigator.clipboard.readText())).split(/\r?\n/); // Windows 클립보드는 CRLF
  expect(links.sort()).toEqual(ids.map((id) => `${new URL(page.url()).origin}/#/notes/${id}`).sort());

  // T36(A-89): 선택한 여러 노트를 텍스트·이미지로 한 번에 복사
  await page.getByRole("button", { name: "텍스트 복사" }).click();
  await expect(page.getByText("보고서 2개를 복사했습니다.")).toBeVisible();
  const multi = await page.evaluate(() => navigator.clipboard.readText());
  expect(multi).toContain(`${numbers[0]} v1 · 클립보드 첫 노트`);
  expect(multi).toContain(`${numbers[1]} v1 · 클립보드 둘째 노트`);
  await page.getByRole("button", { name: "이미지 복사" }).click();
  await expect(page.getByText("보고서 2개를 복사했습니다.")).toBeVisible();
  expect(await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((i) => i.types))).toContain("image/png");

  await page.goto(`/#/notes/${ids[0]}`);
  await page.getByRole("button", { name: "텍스트 복사" }).click();
  await expect(page.locator("main").getByRole("status")).toHaveText("텍스트를 복사했습니다.");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain(`${numbers[0]} v1 · 클립보드 첫 노트`);
  expect(text).not.toContain("클립보드 둘째 노트");
  await page.getByRole("button", { name: "이미지 복사" }).click();
  await expect(page.locator("main").getByRole("status")).toHaveText("이미지를 복사했습니다.");
  const types = await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((i) => i.types));
  expect(types).toContain("image/png");

  // 서버: 개정본을 지정하면서 노트가 둘이면 422, 중복 ID도 422
  const both = await apiCall(page, "POST", "/notes/clipboard", { note_ids: ids, format: "TEXT", revision_id: "00000000-0000-4000-8000-000000000000" });
  expect(both.status).toBe(422);
  expect((await apiCall(page, "POST", "/notes/clipboard", { note_ids: [ids[0], ids[0]], format: "TEXT" })).status).toBe(422);

  // 모바일(검토 전용): 텍스트·이미지 복사 버튼이 없고 API도 거부
  const phone = await (await browser.newContext({ ...devices["iPhone 13"] })).newPage();
  await loginAs(phone, E2E_MEMBER);
  await phone.goto(`/#/notes/${ids[0]}`);
  await expect(phone.getByRole("button", { name: "이 버전 링크 복사" })).toBeVisible();
  await expect(phone.getByRole("button", { name: "텍스트 복사" })).toHaveCount(0);
  await openScreen(phone, "보고서 찾기");
  await expect(phone.getByRole("button", { name: "텍스트 복사" })).toHaveCount(0);
  const blocked = await apiCall(phone, "POST", "/notes/clipboard", { note_ids: [ids[0]], format: "TEXT" });
  expect(blocked.status).toBe(403);
});
