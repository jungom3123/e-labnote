import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen } from "./helpers";

// T19 / AT-068·AT-069: 원본 결과 기준 집계, 미측정 제외, 단위 섞임 경고, 그래프 표시.
test("측정 결과를 원본 결과 기준으로 집계하고 미측정은 0으로 세지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const projectId = (await createProject(page, { code: "ANA-1", name: "집계" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: projectId, work_date: "2026-06-01", title: "점도" })).json.data.id;
  const s1 = (await apiCall(page, "POST", "/samples", { experiment_id: exp, code: "S-1" })).json.data.id;
  const s2 = (await apiCall(page, "POST", "/samples", { experiment_id: exp, code: "S-2" })).json.data.id;

  // 옛 끝점은 마스터에 없는 이름·단위를 422로 거부한다(T31): 항목을 먼저 만든다. 이미 있으면 422라 상태는 확인하지 않는다.
  for (const unit of ["cP", "Pa·s"]) await apiCall(page, "POST", "/measurement-items", { name: "점도", unit, kind: "NUMBER", grade_options: [] });

  for (const [sample, value, status, unit] of [[s1, "1200", "MEASURED", "cP"], [s2, "1350", "MEASURED", "cP"], [s2, "", "NOT_MEASURED", "cP"], [s1, "1.3", "MEASURED", "Pa·s"]]) {
    const r = await apiCall(page, "POST", "/measurement-results", { sample_id: sample, metric_name: "점도", value, value_status: status, unit, method: "B형" });
    expect(r.status).toBe(201);
  }

  await openScreen(page, "측정 결과");
  await page.getByLabel("프로젝트").selectOption({ label: "ANA-1 · 집계" });
  await page.getByLabel("측정 항목").selectOption("점도");
  await expect(page.getByRole("alert").first()).toContainText("단위가 서로 다른 결과");
  await expect(page.getByText("미측정 1건은 값이 없어 집계에서 뺐습니다")).toBeVisible();
  const summary = page.getByRole("table", { name: "요약" });
  await expect(summary.getByRole("row", { name: /cP/ })).toContainText("1275");
  await expect(page.getByRole("img", { name: "점도 (cP) 그래프" })).toBeVisible();
  await page.getByLabel("그래프 종류").selectOption("bar");
  await expect(page.getByRole("img", { name: "점도 (cP) 그래프" }).locator("rect")).toHaveCount(2);
});
