import { expect, type Locator, type Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openView } from "./helpers";

const hashOf = (page: Page) => page.evaluate(() => location.hash);

async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect.poll(() => hashOf(page)).toBe(hash);
}

/** 합성 배합표: 값 있는 행 n개 + 값 없는 행(버전 없음) 하나. */
async function makeTable(page: Page, projectId: string, n: number, name = "상도", code = "U") {
  const t = (await apiCall(page, "POST", `/projects/${projectId}/formulation-tables`, { name, role: name, code })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;

  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);

  for (let i = 0; i < n; i++) expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: String(10 + i) }, remark: "" })).status).toBe(201);

  expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, {})).status).toBe(201);
}

async function makeExperiment(page: Page, projectId: string, date: string) {
  const e = (await apiCall(page, "POST", "/experiments", { project_id: projectId, work_date: date, title: "DRP 끌기" })).json.data;
  const ver = (await apiCall(page, "GET", `/experiments/${e.id}`)).json.data.row_version;
  const r = await apiCall(page, "PUT", `/experiments/${e.id}/slots`, { expected_row_version: ver, slots: [{ name: "상도" }, { name: "하도" }] });

  expect(r.status).toBe(200);

  // SAFETY: 위 POST /experiments 응답의 id는 문자열이다.
  return e.id as string;
}

/** 번호 칸에서 놓을 자리까지 마우스로 끈다. release=false면 놓기 전에 멈춘다. at을 주면 놓을 자리 왼쪽 위에서 그만큼 떨어진 점에 놓는다. */
async function drag(page: Page, from: Locator, to: Locator, release = true, at?: { x: number; y: number }) {
  await from.scrollIntoViewIfNeeded(); // 끄는 중 자동 스크롤은 없다(명세 1장): 둘 다 화면 안에 먼저 둔다
  await to.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;

  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 20, { steps: 3 });
  await page.mouse.move(b.x + (at?.x ?? b.width / 2), b.y + (at?.y ?? b.height / 2), { steps: 8 });

  if (release) {
    await page.mouse.up();
    await page.waitForTimeout(300); // 놓은 뒤 잘못 나가는 요청이 있으면 잡히게 잠깐 기다린다
  }
}

const rowOf = (page: Page, code: string) => page.getByRole("table", { name: "배합표" }).getByRole("rowheader", { name: code, exact: true });

const pick = (page: Page, code: string) => page.getByLabel(`${code} 선택`);

const grid = (page: Page) => page.getByRole("table", { name: "시험 행" });

const head = (page: Page) => grid(page).locator("thead th").first(); // 표 어디에나 놓을 수 있다: 칸 이름 입력칸 위가 아닌 No. 머리 칸을 겨냥한다

const cell = (page: Page, runNo: number, slot: number) =>
  grid(page).locator("tr", { has: page.getByRole("rowheader", { name: new RegExp(`^No\\.${runNo}(\\s|$)`) }) }).locator("td").nth(slot);

const result = (page: Page) => page.getByRole("status", { name: "배합 넣기 결과" });

// AT-136·AT-229: 배합표 행을 실험의 배합 표 어디에나 끌어다 놓기(T34, A-50, T48-e)
test("분할 화면에서 배합표 행을 실험의 배합 표 어디에나 끌어다 놓는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "DRP1", name: "끌기 시험" })).json.data.id;
  const other = (await createProject(page, { code: "DRP2", name: "다른 프로젝트" })).json.data.id;

  await makeTable(page, pid, 4);
  await makeTable(page, pid, 1, "하도", "L");
  await makeTable(page, other, 1);
  const eid = await makeExperiment(page, pid, "2026-06-01");

  await go(page, "#/formulations");
  await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "DRP1 · 끌기 시험" });
  await page.getByLabel("배합표 선택").selectOption({ index: 0 });
  await expect(rowOf(page, "DRP1-U-001")).toBeVisible();
  await expect(pick(page, "DRP1-U-001")).toHaveCount(0); // 한 칸일 때는 선택 칸이 없다

  await go(page, `#/experiments/${eid}`);
  await expect(page.locator(".page-head .sub", { hasText: /^DRP1-T260601/ })).toBeVisible(); // 번호는 h1 아래 정보 줄 맨 앞(A-207)
  await openView(page);
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);

  const body: { formulation_ids: string[]; expected_row_version?: number }[] = [];

  page.on("request", (r) => { if (r.method() === "PUT" && r.url().endsWith("/formulations")) body.push(r.postDataJSON()); });

  const area = page.locator("[data-formulation-drop]");

  await expect(area).toHaveCount(1); // 놓을 자리는 표를 감싼 상자 하나

  // 값 없는 행은 선택·끌기 불가
  await expect(pick(page, "DRP1-U-001")).toBeEnabled();
  await expect(pick(page, "DRP1-U-005")).toBeDisabled();
  await drag(page, rowOf(page, "DRP1-U-005"), head(page));
  expect(body).toHaveLength(0);

  // 입력 칸에서 끌면 끌기가 아니다
  await drag(page, page.getByLabel("DRP1-U-001 수지"), head(page));
  await expect(page.locator(".drag-ghost")).toHaveCount(0);
  expect(body).toHaveLength(0);

  // Esc·칸 밖에서 떼기: 요청 없음. 끄는 동안 표를 감싼 상자에 data-drop-over
  await pick(page, "DRP1-U-001").check();
  await pick(page, "DRP1-U-002").check();
  await expect(page.getByRole("status").filter({ hasText: "선택 2개" })).toBeVisible();
  await drag(page, rowOf(page, "DRP1-U-001"), head(page), false);
  await expect(page.locator(".drag-ghost")).toHaveText("DRP1-U-001 외 1개");
  await expect(area).toHaveAttribute("data-drop-over", "");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".drag-ghost")).toHaveCount(0);
  await drag(page, rowOf(page, "DRP1-U-001"), page.getByRole("heading", { name: "배합", exact: true }));
  expect(body).toHaveLength(0);

  // 선택한 두 행을 머리 칸에: 둘 다 들어가고 선택이 풀린다. 요청은 PUT …/formulations 한 번
  await drag(page, rowOf(page, "DRP1-U-001"), head(page));
  await expect(result(page)).toHaveText("2개를 넣었어요.");
  expect(body).toHaveLength(1);
  expect(Object.keys(body[0]).sort()).toEqual(["expected_row_version", "formulation_ids"]);
  expect(body[0].formulation_ids).toHaveLength(2);
  await expect(cell(page, 2, 0)).toContainText("DRP1-U-002");
  await expect(pick(page, "DRP1-U-001")).not.toBeChecked();
  await expect(pick(page, "DRP1-U-002")).not.toBeChecked();

  // 행의 칸에 선택 없이 한 행: 이미 든 것까지 합쳐 보낸다. 글자가 선택된 번호 칸에서 끌어도 놓인다
  await rowOf(page, "DRP1-U-003").evaluate((el) => window.getSelection()?.selectAllChildren(el));
  await drag(page, rowOf(page, "DRP1-U-003"), cell(page, 1, 0));
  await expect(result(page)).toHaveText("1개를 넣었어요.");
  expect(body).toHaveLength(2);
  expect(body[1].formulation_ids).toHaveLength(3);
  await expect(cell(page, 3, 0)).toContainText("DRP1-U-003");

  // 이미 들어 있는 배합만: 요청 없이 안내
  await drag(page, rowOf(page, "DRP1-U-001"), cell(page, 1, 0));
  await expect(result(page)).toHaveText("이미 들어 있는 배합이에요.");
  expect(body).toHaveLength(2);

  // 하도 배합표의 행을 놓으면 하도 배합 칸에 들어간다
  await go(page, "#/formulations");
  await page.getByLabel("배합표 선택").selectOption({ index: 1 });
  await expect(rowOf(page, "DRP1-L-001")).toBeVisible();
  await drag(page, rowOf(page, "DRP1-L-001"), head(page));
  await expect(result(page)).toHaveText("1개를 넣었어요.");
  expect(body).toHaveLength(3);
  await expect(cell(page, 1, 1)).toContainText("DRP1-L-001");

  // 다른 프로젝트의 배합표: 요청 없이 안내
  await go(page, "#/formulations");
  await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "DRP2 · 다른 프로젝트" });
  await expect(rowOf(page, "DRP2-U-001")).toBeVisible();
  await drag(page, rowOf(page, "DRP2-U-001"), head(page));
  await expect(result(page)).toHaveText("다른 프로젝트의 배합은 놓을 수 없어요.");
  expect(body).toHaveLength(3);

  // 왼쪽 60 %·오른쪽 80 %에서도 같은 자리에 놓인다
  await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "DRP1 · 끌기 시험" });
  await page.getByLabel("배합표 선택").selectOption({ index: 0 });
  await expect(rowOf(page, "DRP1-U-004")).toBeVisible();

  const zoom = async (side: string, times: number) => {
    await openView(page);

    for (let i = 0; i < times; i++) await page.getByRole("group", { name: `${side} 칸 배율` }).getByRole("button", { name: "축소" }).click();
  };

  await zoom("왼쪽", 4);
  await zoom("오른쪽", 2);
  await drag(page, rowOf(page, "DRP1-U-004"), cell(page, 1, 0));
  await expect(result(page)).toHaveText("1개를 넣었어요.");
  await expect(cell(page, 4, 0)).toContainText("DRP1-U-004");
  expect(body).toHaveLength(4);
});

// 행이 없는 표(빈 행)에도 놓을 수 있다
test("행이 없는 배합 표의 빈 행에도 배합을 끌어다 놓는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "DRP4", name: "빈 표 시험" })).json.data.id;

  await makeTable(page, pid, 2);
  const eid = await makeExperiment(page, pid, "2026-06-03");

  await go(page, "#/formulations");
  await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "DRP4 · 빈 표 시험" });
  await expect(rowOf(page, "DRP4-U-001")).toBeVisible();
  await go(page, `#/experiments/${eid}`);
  await openView(page);
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
  await page.keyboard.press("Escape"); // 보기 메뉴(A-192)가 왼쪽 칸 위쪽을 덮으므로 닫고 끈다
  await expect(page.getByRole("button", { name: "보기", exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("table", { name: "시험 행" }).getByText("행이 없어요")).toBeVisible();
  // 빈 행은 표 너비만큼 넓어 좁은 칸에서는 가운데가 칸 밖(가로 스크롤 안쪽)일 수 있다: 보이는 왼쪽 끝 가까이에 놓는다
  await drag(page, rowOf(page, "DRP4-U-001"), page.getByRole("table", { name: "시험 행" }).getByText("행이 없어요"), true, { x: 40, y: 22 });
  await expect(result(page)).toHaveText("1개를 넣었어요.");
  await expect(cell(page, 1, 0)).toContainText("DRP4-U-001");
});

// 작성자가 아니면 놓을 자리가 없다(서버가 다시 검사하는 것과 별개의 편의)
test("작성자가 아니면 배합 칸에 놓을 자리가 없다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "DRP3", name: "읽기 시험" })).json.data.id;
  const eid = await makeExperiment(page, pid, "2026-06-02");

  await go(page, `#/experiments/${eid}`);
  await expect(page.locator("[data-formulation-drop]")).toHaveCount(1);
  await page.getByRole("button", { name: "제출", exact: true }).click();
  await page.getByRole("dialog", { name: "실험을 제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(page.locator(".page-head .badge.ok")).toHaveText("제출됨");

  const ctx = await browser.newContext();
  const m = await ctx.newPage();

  await loginAs(m, E2E_MEMBER);
  await go(m, `#/experiments/${eid}`);
  await expect(m.locator(".page-head .badge.ok")).toHaveText("제출됨");
  await expect(m.locator("[data-formulation-drop]")).toHaveCount(0);
  await ctx.close();
});
