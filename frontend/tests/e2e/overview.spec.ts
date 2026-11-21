import { expect, type Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen } from "./helpers";

async function makeTable(page: Page, projectId: string, name: string, code: string, n: number) {
  const t = (await apiCall(page, "POST", `/projects/${projectId}/formulation-tables`, { name, role: name, code })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;

  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);

  for (let i = 0; i < n; i++) expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: String(10 + i) }, remark: "" })).status).toBe(201);
}

// AT-238: 전체 보기 — 구역 셋의 트리, 20건씩 더보기, 키보드, 열기, 남의 초안
test("전체 보기는 프로젝트·작성자·원료를 트리로 보이고 항목을 눌러 그 화면을 연다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "OVW1", name: "전체 시험" })).json.data.id;

  await makeTable(page, pid, "상도", "U", 3);

  const ids: string[] = [];

  for (let i = 1; i <= 22; i++) {
    const r = await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: `2026-05-${String(i).padStart(2, "0")}`, title: `실험 ${String(i).padStart(2, "0")}` });

    expect(r.status).toBe(201);
    ids.push(r.json.data.id);
  }

  expect((await apiCall(page, "POST", "/materials", { code: "OVM-1", name: "시험 수지", supplier_name: "" })).status).toBe(201);

  const note = (await apiCall(page, "POST", "/notes", { work_date: "2026-05-30" })).json.data;
  const reqs: string[] = [];

  page.on("request", (r) => { if (r.url().endsWith("/api/v1/overview")) reqs.push(r.url()); });

  // 들어가는 길: 런처 타일(모두에게)
  await page.goto("/");
  await page.getByRole("button", { name: "로그아웃" }).waitFor();
  await openScreen(page, "전체 보기");
  await expect(page).toHaveURL(/#\/overview$/);
  await expect(page.getByRole("heading", { name: "전체 보기", level: 1 })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "열린 화면" }).getByRole("tab", { name: "전체 보기", exact: true })).toBeVisible();
  await expect(page.locator("main.page section.panel h2")).toHaveText(["프로젝트", "작성자", "원료"]);
  await expect(page.getByRole("tree")).toHaveCount(3);

  const first = reqs.length; // 개발 빌드의 StrictMode는 효과를 두 번 돌려 1~2번이다

  expect(first).toBeLessThanOrEqual(2);
  await page.waitForTimeout(1500);
  expect(reqs).toHaveLength(first); // 주기 요청 없음

  // 처음에는 접혀 있고 Tab 정지점은 트리마다 하나
  const proj = page.getByRole("treeitem", { name: /^OVW1 · 전체 시험/ });
  const tree = page.getByRole("tree", { name: "프로젝트" });
  const row = (name: string | RegExp) => page.getByRole("treeitem", { name }).locator(".tree-row").first();

  await expect(proj).toHaveAttribute("aria-expanded", "false");
  await expect(proj).toHaveAttribute("aria-level", "1");
  await expect(tree.locator('[role="treeitem"][tabindex="0"]')).toHaveCount(1);

  // 마우스로 펼친다: 실험·배합표 묶음과 자식 수
  await row(/^OVW1 · 전체 시험/).click();
  await expect(proj).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("treeitem", { name: "실험, 22" })).toHaveAttribute("aria-level", "2");
  await expect(page.getByRole("treeitem", { name: "배합표, 1" })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /실험 \d\d/ })).toHaveCount(0); // 접힌 묶음의 자식은 없다

  // 20건씩: 더보기 한 번에 20건 더, 남은 것이 없으면 버튼이 없다
  await row("실험, 22").click();

  const exps = page.getByRole("treeitem", { name: /실험 \d\d/ });

  await expect(exps).toHaveCount(20);
  await expect(exps.first()).toContainText("실험 22"); // 최근 것이 위
  await expect(exps.first()).toHaveAttribute("aria-level", "3");
  await expect(page.getByRole("button", { name: "더보기" })).toHaveCount(1);
  await page.getByRole("button", { name: "더보기" }).click();
  await expect(exps).toHaveCount(22);
  await expect(page.getByRole("button", { name: "더보기" })).toHaveCount(0);

  // 배합표 → 배합
  await row("배합표, 1").click();
  await row(/^U · 상도 · 상도/).click();
  await expect(page.getByRole("treeitem", { name: /-U-00\d/ })).toHaveCount(3);

  // 접기: 묶음 하나를 접으면 자식이 사라진다
  await row("실험, 22").click();
  await expect(exps).toHaveCount(0);

  // 새로 고침: 펼친 상태가 처음으로 돌아가고 자료를 다시 읽는다
  await page.getByRole("button", { name: "전체 보기 새로 고침" }).click();
  await expect(page.getByRole("treeitem", { name: /^OVW1 · 전체 시험/ })).toHaveAttribute("aria-expanded", "false");
  expect(reqs.length).toBeGreaterThan(first);

  // 키보드
  await proj.focus();
  await page.keyboard.press("ArrowRight");
  await expect(proj).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("treeitem", { name: "실험, 22" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(exps.first()).toBeFocused();
  await page.keyboard.press("ArrowLeft"); // 부모로
  await expect(page.getByRole("treeitem", { name: "실험, 22" })).toBeFocused();
  await page.keyboard.press("ArrowLeft"); // 접기
  await expect(page.getByRole("treeitem", { name: "실험, 22" })).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("End");
  await expect(tree.getByRole("treeitem").last()).toBeFocused(); // 보이는 마지막 항목
  await page.keyboard.press("Home");
  await expect(page.getByRole("treeitem", { name: /^COMMON/ })).toBeFocused(); // 공용 프로젝트가 맨 위
  await page.keyboard.press("ArrowDown");
  await proj.focus(); // 다른 시험이 만든 프로젝트가 사이에 있을 수 있다
  await expect(proj).toBeFocused();
  await expect(tree.locator('[role="treeitem"][tabindex="0"]')).toHaveCount(1);

  // Enter: 주소가 있으면 그 화면을 연다(프로젝트 화면, 고른 것 없이)
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/projects$/);
  await page.getByRole("tab", { name: "전체 보기", exact: true }).click();
  await expect(page).toHaveURL(/#\/overview$/);

  // 실험을 누르면 그 실험이 새 탭으로 열리고 전체 보기 탭은 남는다
  await row("실험, 22").click();
  await page.getByRole("link", { name: "실험 22" }).click();
  await expect(page).toHaveURL(new RegExp(`#/experiments/${ids[21]}$`));
  await expect(page.getByRole("tablist", { name: "열린 화면" }).getByRole("tab", { name: "전체 보기", exact: true })).toBeVisible();

  // 작성자 구역: 내 초안은 편집 화면, 원료는 실험·원료 화면
  await page.getByRole("tab", { name: "전체 보기", exact: true }).click();
  await row(/^시험연구원/).click();

  const report = page.getByRole("link", { name: new RegExp(note.display_number) });

  await expect(report).toHaveAttribute("href", /^#\/reports\//);
  await expect(page.getByRole("treeitem", { name: new RegExp(note.display_number) })).toContainText("작성 중");

  await page.getByRole("link", { name: "OVM-1 · 시험 수지" }).click();
  await expect(page).toHaveURL(/#\/catalog$/);

  // 남의 초안(실험·보고서)은 보이지 않는다
  const other = await (await browser.newContext()).newPage();

  await loginAs(other, E2E_MEMBER);

  const seen = (await apiCall(other, "GET", "/overview")).json.data;

  expect(seen.projects.find((p: { code: string }) => p.code === "OVW1").experiments).toHaveLength(0);
  expect(seen.authors.flatMap((a: { reports: { display_number: string }[] }) => a.reports).map((r: { display_number: string }) => r.display_number)).not.toContain(note.display_number);
  expect(seen.materials.some((m: { code: string }) => m.code === "OVM-1")).toBe(true);
});
