import { readFileSync } from "node:fs";
import { expect, Locator, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, setRoles } from "./helpers";

/** 안내 문장이 버튼과 같은 줄에서 그 왼쪽에 있다(T48-p). */
async function expectLeftOnSameLine(left: Locator, right: Locator) {
  const a = (await left.boundingBox())!;
  const b = (await right.boundingBox())!;

  expect(a.x + a.width).toBeLessThanOrEqual(b.x + 1);
  expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThan(a.height);
}

async function makeTable(page: Page, projectId: string, n: number) {
  const t = (await apiCall(page, "POST", `/projects/${projectId}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
  const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;
  expect((await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" })).status).toBe(200);

  for (let i = 0; i < n; i++) {
    expect((await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: String(10 + i) }, remark: "" })).status).toBe(201);
  }
}

async function makeItem(page: Page, body: { name: string; unit: string; kind: string; grade_options: string[] }): Promise<string> {
  const r = await apiCall(page, "POST", "/measurement-items", body);

  expect(r.status).toBe(201);

  return r.json.data.id;
}

type Exp = { id: string; code: string; runs: { id: string }[]; row_version: number };

/** 실험 하나를 API로 만든다: 배합 연결 → 결과 열 → 값(run 번호 0부터) → 선택적으로 제출. */
async function makeExp(page: Page, pid: string, date: string, link: string, itemId: string, values: string[], submit: boolean, fixRun2?: string): Promise<Exp> {
  const created = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: date, title: "비교 시험" })).json.data;
  let x = (await apiCall(page, "GET", `/experiments/${created.id}`)).json.data;

  x = (await apiCall(page, "POST", `/experiments/${created.id}/formulation-links`, { expected_row_version: x.row_version, slot_id: x.slots[0].id, text: link })).json.data.experiment;

  if (fixRun2) {
    const r = await apiCall(page, "POST", `/experiments/${created.id}/formulation-links`, { expected_row_version: x.row_version, slot_id: x.slots[0].id, run_id: x.runs[1].id, text: fixRun2 });

    expect(r.status).toBe(200);
    x = r.json.data.experiment;
  }

  x = (await apiCall(page, "PUT", `/experiments/${created.id}/result-columns`, { expected_row_version: x.row_version, template_version_id: null, extra_item_ids: [itemId] })).json.data;

  const cells = values.map((value, i) => ({ run_id: x.runs[i].id, item_id: itemId, value }));
  const saved = await apiCall(page, "POST", `/experiments/${created.id}/results`, { expected_row_version: x.row_version, cells });

  expect(saved.status).toBe(200);
  x = saved.json.data;

  if (submit) expect((await apiCall(page, "POST", `/experiments/${created.id}/submit`, { expected_row_version: x.row_version })).status).toBe(200);

  return { id: created.id, code: created.code, runs: x.runs, row_version: x.row_version };
}

const foot = (table: ReturnType<Page["getByRole"]>, label: string) => table.getByRole("row", { name: new RegExp(`^${label}`) }).getByRole("cell");

// T33 / AT-129: 배합 넣기 → 항목 넣기 → 요약 → 직접 입력 행 → 행 빼기·되돌리기 → 저장·불러오기 → CSV → 다른 Author
test("측정 결과 비교 표: 배합·항목을 넣어 비교하고 직접 입력 행과 저장·CSV를 쓴다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await setRoles(page, E2E_MEMBER.login, { approver: false });

  const pid = (await createProject(page, { code: "CMP1", name: "비교 시험" })).json.data.id;
  await makeTable(page, pid, 3);

  const cp = await makeItem(page, { name: "CMP점도", unit: "cP", kind: "NUMBER", grade_options: [] });

  await makeItem(page, { name: "CMP점도", unit: "mPa·s", kind: "NUMBER", grade_options: [] });

  const e1 = await makeExp(page, pid, "2026-04-01", "CMP1-U-001", cp, ["1200"], true);
  const e2 = await makeExp(page, pid, "2026-04-02", "CMP1-U-001~002", cp, ["1350", "<5"], true, "CMP1-U-001");
  const draft = await makeExp(page, pid, "2026-04-03", "CMP1-U-002", cp, ["777"], false);

  await page.goto("/#/analytics");
  await expect(page.getByRole("heading", { level: 1, name: "측정 결과" })).toBeVisible();
  await expect(page.getByText("그래프")).toHaveCount(0);
  await expect(page.locator("main p", { hasText: "배합번호를 넣으면" })).toHaveCount(0); // 빈 화면 문장 대신 배합 구역 ? 툴팁(A-167)
  await expect(page.getByRole("combobox", { name: "저장한 표" })).toBeVisible();
  await expect(page.locator("main label", { hasText: /^저장한 표/ })).toHaveCount(0);

  // 키보드로 배합 넣기
  await page.getByRole("combobox", { name: /^프로젝트/ }).selectOption(pid);
  await page.getByRole("combobox", { name: "배합번호" }).fill("001");
  await expect(page.getByRole("option", { name: /CMP1-U-001/ })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  const table = page.getByRole("table", { name: "비교 표" });
  const rowOf = (label: string) => table.getByRole("row", { name: new RegExp(label) });

  await expect(page.getByRole("list", { name: "넣은 배합" })).toContainText("CMP1-U-001");
  await expect(rowOf(`${e1.code}#1`)).toContainText("CMP1-U-001 v1");
  await expect(rowOf(`${e2.code}#1`)).toBeVisible();
  await expect(rowOf(`${e2.code}#2`)).toBeVisible();

  // 값이 있는 항목 → 열. 같은 이름·다른 단위는 다른 열
  await page.getByRole("button", { name: "CMP점도 (cP) 넣기" }).click();
  await expect(table.getByRole("columnheader", { name: "CMP점도 (cP)" })).toBeVisible();
  await expect(rowOf(`${e1.code}#1`)).toContainText("1200");
  await expect(rowOf(`${e2.code}#2`)).toContainText("<5");
  await expect(rowOf(`${e2.code}#2`).getByRole("cell").nth(2)).toHaveAttribute("title", "한계 미만");

  const picker = page.getByRole("region", { name: "비교할 항목" });

  await picker.getByLabel("항목 검색").fill("CMP점도");
  await picker.getByRole("button", { name: "CMP점도 (mPa·s)" }).click();
  await expect(table.getByRole("columnheader", { name: "CMP점도 (mPa·s)" })).toBeVisible();
  await expect(picker.getByRole("button", { name: /새 항목 만들기/ })).toHaveCount(0);

  // 요약: <5는 세지 않는다
  await expect(foot(table, "개수").first()).toHaveText("2");
  await expect(foot(table, "평균").first()).toHaveText("1275");

  // 직접 입력 행
  await page.getByRole("button", { name: "행 추가(직접 입력)" }).click();
  await page.getByLabel("직접 입력 행 1 이름").fill("경쟁사 A");
  await page.getByLabel("경쟁사 A CMP점도 (cP)").fill("1500");
  await page.keyboard.press("Tab");
  await expect(rowOf("경쟁사 A")).toContainText("직접 입력");
  await expect(foot(table, "개수").first()).toHaveText("3");
  await expect(foot(table, "최대").first()).toHaveText("1500");

  await page.getByLabel("경쟁사 A CMP점도 (cP)").fill("N/D");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("경쟁사 A CMP점도 (cP)")).toHaveValue("N/D");
  await expect(foot(table, "개수").first()).toHaveText("2");

  // 요약 끄기·켜기
  const sumBox = page.getByRole("checkbox", { name: /요약 보기/ });
  await sumBox.uncheck();
  await expect(foot(table, "개수")).toHaveCount(0);
  await sumBox.check();
  await expect(foot(table, "개수").first()).toHaveText("2");

  // 행 빼기 → 뺀 행 → 되돌리기 → 다시 빼고 저장
  await page.getByRole("button", { name: `${e1.code}#1 빼기` }).click();
  await expect(rowOf(`${e1.code}#1`)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "뺀 행" })).toContainText(`${e1.code}#1`);
  await expect(foot(table, "개수").first()).toHaveText("1");
  await page.getByRole("button", { name: `${e1.code}#1 되돌리기` }).click();
  await expect(rowOf(`${e1.code}#1`)).toBeVisible();
  await expect(foot(table, "개수").first()).toHaveText("2");
  await page.getByRole("button", { name: `${e2.code}#2 빼기` }).click();
  await expect(page.getByRole("region", { name: "뺀 행" })).toContainText(`${e2.code}#2`);

  // 결과가 없는 배합, 내 초안
  await page.getByRole("combobox", { name: "배합번호" }).fill("003");
  await expect(page.getByRole("option", { name: /CMP1-U-003/ })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(table).toContainText("CMP1-U-003 · 보이는 실험 행이 없어요.");
  await page.getByRole("combobox", { name: "배합번호" }).fill("002");
  await expect(page.getByRole("option", { name: /CMP1-U-002/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(rowOf(`${draft.code}#1`)).toContainText("(초안)");

  // 저장 → 새로 고침 → 불러오기
  await page.getByLabel("표 이름").fill("CMP 비교");
  await expectLeftOnSameLine(page.getByRole("status").filter({ hasText: "저장하지 않은 변경" }), page.getByRole("button", { name: "저장", exact: true }));
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "저장하지 않은 변경" })).toHaveCount(0);
  await page.reload();
  await page.getByRole("combobox", { name: /^저장한 표/ }).selectOption({ label: `CMP 비교 · ${E2E_USER.display}` });
  await expect(rowOf(`${e1.code}#1`)).toContainText("1200");
  await expect(page.getByLabel("직접 입력 행 1 이름")).toHaveValue("경쟁사 A");
  await expect(page.getByLabel("경쟁사 A CMP점도 (cP)")).toHaveValue("N/D");
  await expect(page.getByRole("region", { name: "뺀 행" })).toContainText(`${e2.code}#2`);

  // 살아 있는 보기: 실험 값을 고치면 다시 열 때 새 값
  const cur = (await apiCall(page, "GET", `/experiments/${e1.id}`)).json.data;

  expect((await apiCall(page, "POST", `/experiments/${e1.id}/results`, { expected_row_version: cur.row_version, cells: [{ run_id: e1.runs[0].id, item_id: cp, value: "1111" }] })).status).toBe(200);
  await page.reload();
  await page.getByRole("combobox", { name: /^저장한 표/ }).selectOption({ label: `CMP 비교 · ${E2E_USER.display}` });
  await expect(rowOf(`${e1.code}#1`)).toContainText("1111");

  // CSV
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "CSV 내려받기" }).click()]);
  const csv = readFileSync(await dl.path(), "utf-8");

  expect(csv).toContain("CMP점도 (cP)");
  expect(csv).toContain("직접 입력");
  expect(csv).toContain("평균");

  // 같은 이름·다른 단위 열은 따로 입력할 수 있다
  await expect(page.getByLabel("경쟁사 A CMP점도 (mPa·s)")).toBeVisible();

  // 다른 이름으로 저장 → 이름 없는 행은 저장을 막는다 → 항목 빼기 확인 → 삭제 확인·취소
  await page.getByLabel("표 이름").fill("CMP 삭제용");
  await page.getByRole("button", { name: "다른 이름으로 저장" }).click();
  await expect(page.getByRole("combobox", { name: /^저장한 표/ })).toContainText("CMP 삭제용");
  await page.getByRole("button", { name: "행 추가(직접 입력)" }).click();
  await expect(page.getByRole("button", { name: "저장", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "다른 이름으로 저장" })).toBeDisabled();
  await page.getByRole("button", { name: "직접 입력 행 2 행 빼기" }).click();
  await expect(page.getByRole("button", { name: "저장", exact: true })).toBeEnabled();

  await page.getByRole("button", { name: "CMP점도 (cP) 빼기", exact: true }).click();

  const drop = page.getByRole("dialog", { name: "CMP점도 (cP) 항목을 뺄까요?" });

  await expect(drop).toContainText("직접 입력한 값 1개가 함께 지워져요.");
  await drop.getByRole("button", { name: "빼기" }).click();
  await expect(table.getByRole("columnheader", { name: "CMP점도 (cP)" })).toHaveCount(0);
  await expect(page.getByLabel("경쟁사 A CMP점도 (cP)")).toHaveCount(0);

  await page.getByRole("button", { name: "삭제", exact: true }).click();

  const del = page.getByRole("dialog", { name: "저장한 표를 삭제할까요?" });

  await expect(del).toContainText("저장한 표와 직접 입력한 행이 지워져요.");
  await del.getByRole("button", { name: "취소" }).click();
  await expect(del).toHaveCount(0);
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  await del.getByRole("button", { name: "삭제" }).click();
  await expect(page.getByRole("combobox", { name: /^저장한 표/ }).getByRole("option", { name: /CMP 삭제용/ })).toHaveCount(0);
  await expect(page.getByLabel("표 이름")).toHaveValue("");

  // 다른 Author: 저장한 표는 보이고 저장 대신 다른 이름으로 저장만, 남의 초안은 안 보인다
  const other = await (await browser.newContext()).newPage();

  await loginAs(other, E2E_MEMBER);
  await other.goto("/#/analytics");
  await other.getByRole("combobox", { name: /^저장한 표/ }).selectOption({ label: `CMP 비교 · ${E2E_USER.display}` });

  const view = other.getByRole("table", { name: "비교 표" });

  await expect(view).toContainText("CMP1-U-002 · 보이는 실험 행이 없어요.");
  await expect(view).not.toContainText("(초안)");
  await expect(other.getByLabel("직접 입력 행 1 이름")).toHaveValue("경쟁사 A");
  await expect(other.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  await expect(other.getByRole("button", { name: "다른 이름으로 저장" })).toBeVisible();
  await expect(other.getByRole("button", { name: "삭제" })).toHaveCount(0);

  // 남의 표를 고치면 안내가 다른 이름으로 저장 왼쪽에 뜬다
  await other.getByLabel("직접 입력 행 1 이름").fill("경쟁사 B");
  await expectLeftOnSameLine(other.getByRole("status").filter({ hasText: "저장하지 않은 변경" }), other.getByRole("button", { name: "다른 이름으로 저장" }));

  // 행 이름 링크로 실험 화면
  await view.getByRole("link", { name: `${e1.code}#1` }).click();
  await expect(other).toHaveURL(new RegExp(`#/experiments/${e1.id}$`));
});
