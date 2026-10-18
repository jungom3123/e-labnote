import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs } from "./helpers";

test("번호 정확 일치가 먼저 나오고 권한 없는 사용자에게는 결과·개수가 없다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  const projectId = (await apiCall(page, "POST", "/projects", { code: "SRCH-1", name: "검색" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: projectId, code: "0077", title: "검색 실험" })).json.data.id;
  const a = (await apiCall(page, "POST", "/notes", { project_id: projectId, work_date: "2026-06-01" })).json.data;
  await apiCall(page, "PATCH", `/notes/${a.note_id}/draft`, {
    __ifMatch: a.etag, title: "번호로 연결한 기록", primary_experiment_state: "LINKED", primary_experiment_id: exp,
  });
  const b = (await apiCall(page, "POST", "/notes", { project_id: projectId, work_date: "2026-06-01" })).json.data;
  await apiCall(page, "PATCH", `/notes/${b.note_id}/draft`, { __ifMatch: b.etag, title: "본문에 언급", result_summary: "0077 실험 참고" });

  await page.getByRole("link", { name: "검색" }).click();
  await page.getByLabel("검색어").fill("0077");
  await page.getByRole("button", { name: "검색" }).click();
  const results = page.getByRole("region", { name: "검색 결과" });
  await expect(results.getByRole("status")).toHaveText("총 2건");
  await expect(results.getByRole("listitem").first()).toContainText("번호로 연결한 기록");
  await expect(results.getByRole("listitem").first()).toContainText("번호 일치");

  const other = await (await browser.newContext()).newPage();
  await loginAs(other, E2E_MEMBER);
  await other.getByRole("link", { name: "검색" }).click();
  await other.getByLabel("검색어").fill("0077");
  await other.getByRole("button", { name: "검색" }).click();
  await expect(other.getByRole("region", { name: "검색 결과" }).getByRole("status")).toHaveText("총 0건");
});
