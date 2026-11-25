import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen } from "./helpers";

test("번호 정확 일치가 먼저 나오고 역할이 없는 사용자는 제출본만 보고 남의 초안은 보지 못한다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  const projectId = (await createProject(page, { code: "SRCH1", name: "검색" })).json.data.id;
  const created = (await apiCall(page, "POST", "/experiments", { project_id: projectId, work_date: "2026-06-01", title: "검색 실험" })).json.data;
  const exp = created.id;
  const code: string = created.code; // 번호는 서버가 붙인다(A-63)
  // 제출한 실험만 보고서에 넣을 수 있다(A-85). 목록에만 넣는다(parts 빈 배열)
  const row_version = (await apiCall(page, "GET", `/experiments/${exp}`)).json.data.row_version;
  expect((await apiCall(page, "POST", `/experiments/${exp}/submit`, { expected_row_version: row_version })).status).toBe(200);
  const a = (await apiCall(page, "POST", "/notes", { work_date: "2026-06-01" })).json.data;
  const titled = (await apiCall(page, "PATCH", `/notes/${a.note_id}/draft`, { __ifMatch: a.etag, title: "번호로 연결한 기록" })).json.data;
  expect((await apiCall(page, "POST", `/notes/${a.note_id}/excerpts`, { expected_draft_version: titled.draft_version, experiment_id: exp, parts: [], run_ids: null, insert_at: null })).status).toBe(200);
  const b = (await apiCall(page, "POST", "/notes", { work_date: "2026-06-01" })).json.data;
  await apiCall(page, "PATCH", `/notes/${b.note_id}/draft`, { __ifMatch: b.etag, title: "본문에 언급", result_summary: `${code} 실험 참고` });

  await openScreen(page, "보고서 찾기");
  await page.getByLabel("검색어").fill(code);
  await page.getByRole("button", { name: "검색", exact: true }).click();
  const results = page.getByRole("region", { name: "검색 결과" });
  await expect(results.getByRole("status")).toHaveText("총 2건");
  await expect(results.getByRole("listitem").first()).toContainText("번호로 연결한 기록");
  await expect(results.getByRole("listitem").first()).toContainText("번호 일치");

  const other = await (await browser.newContext()).newPage();
  await loginAs(other, E2E_MEMBER);
  await openScreen(other, "보고서 찾기");
  await other.getByLabel("검색어").fill(code);
  await other.getByRole("button", { name: "검색", exact: true }).click();
  await expect(other.getByRole("region", { name: "검색 결과" }).getByRole("status")).toHaveText("총 0건"); // 두 노트 모두 초안이다(A-29). 제출·승인된 기록은 로그인 사용자 모두 검색한다(AT-086);
});

// A-196: 검색 전에는 최근 보고서 5개(기존 목록 API), 검색하면 결과로 바뀐다
test("검색 전에는 최근 보고서를 보이고 검색하면 결과로 바뀐다", async ({ page }) => {
  await loginAs(page, E2E_USER);

  const a = (await apiCall(page, "POST", "/notes", { work_date: "2026-06-03" })).json.data;

  await apiCall(page, "PATCH", `/notes/${a.note_id}/draft`, { __ifMatch: a.etag, title: "최근 시작점" });
  await page.goto("/#/search");

  const recent = page.getByRole("region", { name: "최근 보고서" });

  await expect(recent.getByRole("link")).not.toHaveCount(0);
  expect(await recent.getByRole("link").count()).toBeLessThanOrEqual(5);
  await expect(page.locator(".page .hint")).toHaveAccessibleDescription("번호·제목·본문으로 찾아요.");
  await page.getByLabel("검색어").fill("최근 시작점");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await expect(page.getByRole("region", { name: "검색 결과" })).toBeVisible();
  await expect(recent).toHaveCount(0);
});
