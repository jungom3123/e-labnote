import { expect, type Locator, type Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs } from "./helpers";

const hashOf = (page: Page) => page.evaluate(() => location.hash);

async function go(page: Page, hash: string) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await expect.poll(() => hashOf(page)).toBe(hash);
}

/** 합성 배합표: 값 있는 행 n개 + 값 없는 행(버전 없음) 하나. */
async function makeTable(page: Page, projectId: string, n: number) {
  const t = (await apiCall(page, "POST", `/projects/${projectId}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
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

/** 번호 칸에서 놓을 자리까지 마우스로 끈다. release=false면 놓기 전에 멈춘다. */
async function drag(page: Page, from: Locator, to: Locator, release = true) {
  await from.scrollIntoViewIfNeeded(); // 끄는 중 자동 스크롤은 없다(명세 1장): 둘 다 화면 안에 먼저 둔다
  await to.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;

  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 20, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });

  if (release) {
    await page.mouse.up();
    await page.waitForTimeout(300); // 놓은 뒤 잘못 나가는 요청이 있으면 잡히게 잠깐 기다린다
  }
}

const rowOf = (page: Page, code: string) => page.getByRole("table", { name: "배합표" }).getByRole("rowheader", { name: code, exact: true });

const pick = (page: Page, code: string) => page.getByLabel(`${code} 선택`);

const head = (page: Page, i: number) => page.getByRole("table", { name: "시험 행" }).locator("th[data-slot-id]").nth(i);

const cell = (page: Page, runNo: number, slot: number) =>
  page.getByRole("table", { name: "시험 행" }).locator("tr", { has: page.getByRole("rowheader", { name: new RegExp(`^No\\.${runNo}(\\s|$)`) }) }).locator("td[data-formulation-drop]").nth(slot);

const result = (page: Page) => page.getByRole("status", { name: "배합 넣기 결과" });

// AT-136: 배합표 행을 실험 배합 칸으로 끌어다 놓기(T34, A-50)
test("분할 화면에서 배합표 행을 실험의 배합 칸에 끌어다 놓는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "DRP-1", name: "끌기 시험" })).json.data.id;
  const other = (await createProject(page, { code: "DRP-2", name: "다른 프로젝트" })).json.data.id;

  await makeTable(page, pid, 3);
  await makeTable(page, other, 1);
  const eid = await makeExperiment(page, pid, "2026-06-01");

  await go(page, "#/formulations");
  await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "DRP-1 · 끌기 시험" });
  await expect(rowOf(page, "DRP-1-U-001")).toBeVisible();
  await expect(pick(page, "DRP-1-U-001")).toHaveCount(0); // 한 칸일 때는 선택 칸이 없다

  await go(page, `#/experiments/${eid}`);
  await expect(page.getByRole("heading", { name: /^\[DRP-1-T260601/ })).toBeVisible();
  await page.getByRole("button", { name: "좌우 분할" }).click();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);

  const body: { slot_id?: string; run_id?: string; formulation_ids: string[]; expected_row_version?: number }[] = [];

  page.on("request", (r) => { if (r.method() === "POST" && r.url().includes("/formulation-links")) body.push(r.postDataJSON()); });

  // 값 없는 행은 선택·끌기 불가
  await expect(pick(page, "DRP-1-U-001")).toBeEnabled();
  await expect(pick(page, "DRP-1-U-004")).toBeDisabled();
  await drag(page, rowOf(page, "DRP-1-U-004"), head(page, 0));
  expect(body).toHaveLength(0);

  // 입력 칸에서 끌면 끌기가 아니다
  await drag(page, page.getByLabel("DRP-1-U-001 수지"), head(page, 0));
  await expect(page.locator(".drag-ghost")).toHaveCount(0);
  expect(body).toHaveLength(0);

  // Esc·칸 밖에서 떼기: 요청 없음
  await pick(page, "DRP-1-U-001").check();
  await pick(page, "DRP-1-U-002").check();
  await expect(page.getByRole("status").filter({ hasText: "선택 2개" })).toBeVisible();
  await drag(page, rowOf(page, "DRP-1-U-001"), head(page, 0), false);
  await expect(page.locator(".drag-ghost")).toHaveText("DRP-1-U-001 외 1개");
  await expect(head(page, 0)).toHaveAttribute("data-drop-over", "");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".drag-ghost")).toHaveCount(0);
  await drag(page, rowOf(page, "DRP-1-U-001"), page.getByRole("heading", { name: "배합", exact: true }));
  expect(body).toHaveLength(0);

  // 선택한 두 행을 상도 칸 머리글에: 요청은 집어 놓기와 같은 모양
  await drag(page, rowOf(page, "DRP-1-U-001"), head(page, 0));
  await expect(result(page)).toHaveText("2개를 상도 칸에 넣었습니다.");
  expect(body).toHaveLength(1);
  expect(Object.keys(body[0]).sort()).toEqual(["expected_row_version", "formulation_ids", "slot_id"]);
  expect(body[0].formulation_ids).toHaveLength(2);
  await expect(cell(page, 2, 0)).toContainText("DRP-1-U-002");
  await expect(pick(page, "DRP-1-U-001")).not.toBeChecked();

  // 집어 놓기(놓기 버튼)와 같은 요청 모양: 같은 두 행을 하도 칸에 집어 놓고 비교한다
  const list = page.getByRole("listbox", { name: "배합 목록" });

  await list.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "하도 칸에 놓기" }).click();
  await expect(result(page)).toHaveText("2개를 하도 칸에 넣었습니다.");
  expect(body).toHaveLength(2);
  expect(Object.keys(body[1]).sort()).toEqual(Object.keys(body[0]).sort());
  expect([...body[1].formulation_ids].sort()).toEqual([...body[0].formulation_ids].sort());
  body.length = 1; // 아래 단계는 드롭 요청만 센다

  // 글자가 선택된 번호 칸에서 끌어도 놓인다. 선택 없이 한 행을 차시 1의 하도 칸에: run_id가 든 요청
  await rowOf(page, "DRP-1-U-003").evaluate((el) => window.getSelection()?.selectAllChildren(el));
  await drag(page, rowOf(page, "DRP-1-U-003"), cell(page, 1, 1));
  await expect(result(page)).toHaveText("No.1의 하도 칸에 놓았습니다.");
  await expect(cell(page, 1, 1)).toContainText("DRP-1-U-003");
  expect(body).toHaveLength(2);
  expect(body[1]).toMatchObject({ slot_id: expect.any(String), run_id: expect.any(String) });
  expect(body[1].formulation_ids).toHaveLength(1);

  // 두 행을 차시 칸 하나에: 서버 422 문구, 선택은 남는다
  await pick(page, "DRP-1-U-001").check();
  await pick(page, "DRP-1-U-002").check();
  await drag(page, rowOf(page, "DRP-1-U-001"), cell(page, 2, 1));
  await expect(page.getByRole("alert").filter({ hasText: "한 행의 한 칸에는 배합 하나만 넣습니다." })).toBeVisible();
  await expect(pick(page, "DRP-1-U-001")).toBeChecked();
  expect(body).toHaveLength(3);

  // 다른 프로젝트의 배합표: 요청 없이 안내
  await go(page, "#/formulations");
  await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "DRP-2 · 다른 프로젝트" });
  await expect(rowOf(page, "DRP-2-U-001")).toBeVisible();
  await drag(page, rowOf(page, "DRP-2-U-001"), head(page, 0));
  await expect(result(page)).toHaveText("다른 프로젝트의 배합은 놓을 수 없습니다.");
  expect(body).toHaveLength(3);

  // 왼쪽 60 %·오른쪽 80 %에서도 같은 자리에 놓인다
  await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "DRP-1 · 끌기 시험" });
  await expect(rowOf(page, "DRP-1-U-002")).toBeVisible();

  const zoom = async (side: string, times: number) => {
    for (let i = 0; i < times; i++) await page.getByRole("group", { name: `${side} 칸 배율` }).getByRole("button", { name: "축소" }).click();
  };

  await zoom("왼쪽", 4);
  await zoom("오른쪽", 2);
  await drag(page, rowOf(page, "DRP-1-U-002"), cell(page, 1, 0));
  await expect(result(page)).toHaveText("No.1의 상도 칸에 놓았습니다.");
  await expect(cell(page, 1, 0)).toContainText("DRP-1-U-002");
  expect(body).toHaveLength(4);
});

// 작성자가 아니면 놓을 자리가 없다(서버가 다시 검사하는 것과 별개의 편의)
test("작성자가 아니면 배합 칸에 놓을 자리가 없다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "DRP-3", name: "읽기 시험" })).json.data.id;
  const eid = await makeExperiment(page, pid, "2026-06-02");

  await go(page, `#/experiments/${eid}`);
  await expect(page.locator("th[data-formulation-drop]")).toHaveCount(2);
  await page.getByRole("button", { name: "제출", exact: true }).click();
  await page.getByRole("group", { name: "제출 확인" }).getByRole("button", { name: "제출" }).click();
  await expect(page.getByText("제출됨 · 모두 볼 수 있습니다")).toBeVisible();

  const ctx = await browser.newContext();
  const m = await ctx.newPage();

  await loginAs(m, E2E_MEMBER);
  await go(m, `#/experiments/${eid}`);
  await expect(m.getByText("제출됨 · 모두 볼 수 있습니다")).toBeVisible();
  await expect(m.locator("[data-formulation-drop]")).toHaveCount(0);
  await ctx.close();
});
