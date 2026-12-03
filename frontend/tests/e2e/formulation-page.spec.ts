import { expect, test, type Page } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen } from "./helpers";

const grid = (page: Page) => page.getByRole("table", { name: "배합표" });

/** 배합표 화면을 열고 프로젝트를 고른다 */
async function openProject(page: Page, label: string) {
  await openScreen(page, "배합표");
  await expect(page.getByRole("heading", { name: "배합표", exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: /^프로젝트/ }).selectOption({ label });
}

/** 표 창으로 배합표를 만든다 */
async function makeTable(page: Page, name: string, code: string, role = "") {
  await page.getByRole("button", { name: "배합표 추가" }).click();
  const dialog = page.getByRole("dialog", { name: "배합표 추가" });

  await dialog.getByLabel("배합표 이름").fill(name);

  if (role) await dialog.getByLabel("역할", { exact: true }).fill(role);
  await dialog.getByLabel("표 약어").fill(code);
  await dialog.getByRole("button", { name: "만들기" }).click();
  await expect(dialog).toHaveCount(0);
}

/** 열 추가 창에서 열 이름·단위로 열을 더한다 */
async function addNamedColumn(page: Page, name: string) {
  await page.getByRole("button", { name: "열 추가", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "열 추가" });

  await dialog.getByLabel("열 이름").fill(name);
  await dialog.getByRole("button", { name: "추가", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

// T29 / AT-103 + AT-192·AT-194(T47): 배합표 여러 개, 원료 열, 새 행 저장, 행 복사, 프로젝트 범위 번호
test("배합표를 만들고 원료 열·새 행·복사·표 전환으로 번호가 프로젝트 안에서 이어진다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await createProject(page, { code: "COAT1", name: "코팅" });

  await openScreen(page, "실험·원료");
  const materials = page.getByRole("region", { name: "원료" });
  await materials.getByRole("button", { name: "원료 등록" }).click();

  const matDlg = page.getByRole("dialog", { name: "원료 등록" });

  await matDlg.getByLabel("원료 코드").fill("AC-100");
  await matDlg.getByLabel("원료명").fill("아크릴 수지");
  await matDlg.getByRole("button", { name: "등록" }).click();
  await expect(materials).toContainText("아크릴 수지");

  await openProject(page, "COAT1 · 코팅");

  // 표 창(AT-194): 화면 안 인라인 양식·`역할(선택)` 없음, 이름·약어가 비면 만들기 비활성
  await page.getByRole("button", { name: "배합표 추가" }).click();
  const dialog = page.getByRole("dialog", { name: "배합표 추가" });

  await expect(page.getByRole("main").getByRole("heading", { name: "새 배합표" })).toHaveCount(0);
  await expect(page.getByLabel("역할(선택)")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "만들기" })).toBeDisabled();
  await dialog.getByLabel("배합표 이름").fill("상도");
  await dialog.getByLabel("역할", { exact: true }).fill("상도");
  await dialog.getByLabel("표 약어").fill("U");
  await dialog.getByRole("button", { name: "만들기" }).click();
  await expect(dialog).toHaveCount(0);

  const switcher = page.getByLabel("배합표 선택");
  await expect(switcher.locator("option:checked")).toHaveText("U · 상도") // 이름과 같은 역할은 한 번만(A-170);

  // 표 단위는 % ↔ g 스위치이고(A-242), 정하기 전에는 회색·가운데이며 행·열 추가가 막힌다
  await expect(page.getByRole("switch", { name: "g", exact: true })).toHaveAttribute("data-state", "unset");
  await expect(page.getByRole("button", { name: "행 추가" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "열 추가", exact: true })).toBeDisabled();
  await expect(page.getByText("단위를 먼저 고르세요.")).toBeVisible();
  await page.getByRole("switch", { name: "g", exact: true }).click();
  await expect(page.locator("#table-unit-msg")).toHaveText("");
  await expect(page.getByRole("switch", { name: "g", exact: true })).toBeChecked();
  // 스위치 옆 이름을 눌러도 그 값을 고른다(A-242)
  await page.locator(".switch-side", { hasText: "%" }).click();
  await expect(page.getByRole("switch", { name: "g", exact: true })).toHaveAttribute("data-state", "off");
  await page.locator(".switch-side", { hasText: "g" }).click();
  await expect(page.getByRole("switch", { name: "g", exact: true })).toBeChecked();
  await expect(page.getByRole("button", { name: "행 추가" })).toBeEnabled();

  // 열 추가는 표 위 도구 줄의 버튼 → 창(AT-234). 표 머리에는 없다
  await expect(grid(page).getByRole("button", { name: "열 추가" })).toHaveCount(0);

  await page.getByRole("button", { name: "열 추가", exact: true }).click();
  const col = page.getByRole("dialog", { name: "열 추가" });

  await expect(page.getByLabel("종류")).toHaveCount(0);
  await expect(page.getByLabel("원료가 아닌 열 이름")).toHaveCount(0);
  await col.getByRole("combobox", { name: "원료 검색" }).fill("아크");
  await expect(col.getByRole("listbox", { name: "원료 제안" })).toContainText("아크릴 수지 · AC-100");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(col.getByLabel("열 이름")).toBeDisabled(); // 원료와 열 이름은 둘 중 하나
  await expect(col.getByLabel("단위")).toBeDisabled();
  await col.getByRole("button", { name: "추가", exact: true }).click();
  await expect(grid(page).getByRole("columnheader", { name: "아크릴 수지 (g)" })).toBeVisible();

  // 열 이름 + 단위: 텍스트 열은 머리에 괄호가 없다
  await page.getByRole("button", { name: "열 추가", exact: true }).click();
  await col.getByLabel("열 이름").fill("메모");
  await col.getByLabel("단위").selectOption("TEXT");
  await col.getByRole("button", { name: "추가", exact: true }).click();
  await expect(grid(page).getByRole("columnheader", { name: "메모", exact: true })).toBeVisible();
  await addNamedColumn(page, "점도");
  await expect(grid(page).getByRole("columnheader", { name: "점도 (g)" })).toBeVisible();

  // 새 행은 표의 저장을 누를 때만 서버에 간다
  await page.getByRole("button", { name: "행 추가" }).click();
  await expect(grid(page).getByLabel("새 행 1 일련번호")).toHaveValue("1");
  await grid(page).getByLabel("새 행 1 아크릴 수지").fill("16.449");
  await page.keyboard.press("Tab"); // 같은 행의 다른 칸
  await page.keyboard.press("Tab"); // 행 밖으로 나가도 저장되지 않는다
  await expect(grid(page).getByRole("rowheader", { name: "COAT1-U-001" })).toHaveCount(0);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(grid(page).getByRole("rowheader", { name: "COAT1-U-001" })).toBeVisible();
  await expect(grid(page).getByLabel("COAT1-U-001 아크릴 수지")).toHaveValue("16.449");

  await grid(page).getByRole("button", { name: "COAT1-U-001 복사" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("COAT1-U-002로 복사했어요.");
  await expect(grid(page).getByLabel("COAT1-U-002 아크릴 수지")).toHaveValue("16.449");

  // 이미 있는 약어면 창이 열린 채 그 칸에 알린다
  await page.getByRole("button", { name: "배합표 추가" }).click();
  await dialog.getByLabel("배합표 이름").fill("중복");
  await dialog.getByLabel("표 약어").fill("U");
  await dialog.getByRole("button", { name: "만들기" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("표 약어")).toHaveAttribute("aria-invalid", "true");
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toHaveCount(0);

  await makeTable(page, "하도", "L", "하도");
  await expect(switcher.locator("option:checked")).toHaveText("L · 하도");
  await expect(grid(page).getByRole("rowheader", { name: /COAT1-/ })).toHaveCount(0);
  await page.getByRole("switch", { name: "g", exact: true }).click();
  await page.getByRole("button", { name: "행 추가" }).click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(grid(page).getByRole("rowheader", { name: "COAT1-L-001" })).toBeVisible();

  await switcher.selectOption({ label: "U · 상도" });
  await expect(grid(page).getByRole("rowheader", { name: /COAT1-U-\d+/ })).toHaveText(["COAT1-U-001", "COAT1-U-002"]);

  // 소유자가 아닌 Author: 읽기 전용 + 안내 + 표 복사
  const other = await (await browser.newContext()).newPage();

  await loginAs(other, E2E_MEMBER);
  await openProject(other, "COAT1 · 코팅");
  await other.getByLabel("배합표 선택").selectOption({ label: "U · 상도" });
  await expect(other.getByText(`이 배합표는 ${E2E_USER.display}만 작성할 수 있어요. 복사해서 쓰세요.`)).toBeVisible();
  await expect(grid(other).getByRole("button", { name: "COAT1-U-001 수정" })).toHaveCount(0);
  await expect(other.getByRole("button", { name: "행 추가" })).toHaveCount(0);
  await expect(other.getByRole("button", { name: "열 추가", exact: true })).toHaveCount(0);
  await expect(other.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  await other.getByRole("button", { name: "배합표 복사" }).click();
  const copy = other.getByRole("dialog", { name: "배합표 복사" });

  await expect(copy.getByLabel("배합표 이름")).toHaveValue("상도 복사");
  await copy.getByLabel("표 약어").fill("UM");
  await copy.getByRole("button", { name: "만들기" }).click();
  await expect(other.getByLabel("배합표 선택").locator("option:checked")).toContainText("UM");
  await expect(grid(other).getByRole("rowheader", { name: "COAT1-UM-001" })).toBeVisible();
  await expect(other.getByRole("button", { name: "행 추가" })).toBeVisible();

  await openScreen(page, "프로젝트");
  await expect(page.getByRole("option", { name: "약어-실험번호-배합번호" })).toHaveCount(0);
});

// AT-192 (A-145, T47): 새 행의 일련번호·표의 저장·부분 실패
test("새 행은 일련번호를 고쳐 가며 표의 저장 하나로 한꺼번에 저장하고, 실패한 행만 남는다", async ({ page }) => {
  const posts: string[] = [];

  page.on("request", (r) => { if (r.method() === "POST" && new URL(r.url()).pathname.endsWith("/rows")) posts.push(r.url()); });

  await loginAs(page, E2E_USER);
  await createProject(page, { code: "ROW1", name: "행 시험" });
  await openProject(page, "ROW1 · 행 시험");
  await makeTable(page, "행", "R");
  await page.getByRole("switch", { name: "g", exact: true }).click();
  await addNamedColumn(page, "점도");

  const save = page.getByRole("button", { name: "저장", exact: true });
  const g = grid(page);

  // 옛 방식의 흔적이 없다
  await expect(page.getByRole("button", { name: "행 (+)" })).toHaveCount(0);
  await expect(page.getByLabel("일련번호 직접 입력")).toHaveCount(0);
  await expect(page.getByText("(새 행)")).toHaveCount(0);
  await expect(save).toBeDisabled(); // 새 행이 없으면 저장은 꺼져 있다

  // 저장은 도구 줄의 오른쪽 끝, 표보다 위(AT-234)
  await page.getByRole("button", { name: "행 추가" }).click();
  const sb = (await save.boundingBox())!;
  const sec = (await page.getByRole("region", { name: "배합 구성" }).boundingBox())!;

  expect(Math.abs(sb.x + sb.width - ((await g.boundingBox())!.x + (await g.boundingBox())!.width))).toBeLessThanOrEqual(1); // 구역 안쪽 끝 = 표 오른쪽 끝(구역은 흰 면 + 안쪽 24px, A-195)
  expect(sb.x + sb.width).toBeLessThan(sec.x + sec.width);
  expect(sb.y + sb.height).toBeLessThanOrEqual((await g.boundingBox())!.y);

  // 값을 넣고 행을 떠나도 서버에 가지 않는다. 일련번호는 1, 2, (7로 고친 뒤) 8
  await expect(g.getByLabel("새 행 1 일련번호")).toHaveValue("1");
  await expect(g.getByRole("rowheader").first()).toContainText("ROW1-R-"); // 번호 앞글자는 글자
  await g.getByLabel("새 행 1 점도").fill("5");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(posts).toHaveLength(0);
  await page.getByRole("button", { name: "행 추가" }).click();
  await expect(g.getByLabel("새 행 2 일련번호")).toHaveValue("2");
  await g.getByLabel("새 행 2 일련번호").fill("7");
  await page.getByRole("button", { name: "행 추가" }).click();
  await expect(g.getByLabel("새 행 3 일련번호")).toHaveValue("8");
  await g.getByLabel("새 행 3 일련번호").fill("1"); // 첫 행과 같은 번호

  await save.click();
  await expect(g.getByRole("rowheader", { name: "ROW1-R-001" })).toBeVisible();
  await expect(g.getByRole("rowheader", { name: "ROW1-R-007" })).toBeVisible();
  expect(posts).toHaveLength(2); // 겹친 행은 보내지 않는다
  await expect(g.getByLabel("새 행 1 일련번호")).toHaveAttribute("aria-invalid", "true");
  await expect(g.getByText("이미 쓰인 일련번호예요.")).toBeVisible();
  await expect(page.locator("main").getByRole("status")).toContainText("2개 행을 저장했어요.");

  // 남은 행 취소 → 새 행 0개, 저장 꺼짐
  await g.getByRole("button", { name: "새 행 1 취소" }).click();
  await expect(g.getByLabel("새 행 1 일련번호")).toHaveCount(0);
  await expect(save).toBeDisabled();

  // 값이 빈 새 행은 번호만 있는 행(버전 칸 —)이 된다
  await page.getByRole("button", { name: "행 추가" }).click();
  await expect(g.getByLabel("새 행 1 일련번호")).toHaveValue("8");
  await save.click();
  const empty = g.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "ROW1-R-008" }) });

  await expect(empty).toContainText("—");

  // 서버가 422 fields.serial로 답하면 그 행만 남고 그 글이 보인다
  await page.route("**/rows", (r) => (r.request().method() === "POST"
    ? r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: { code: "VALIDATION_FAILED", message: "입력을 확인하세요.", fields: { serial: "이미 쓰인 일련번호예요." }, request_id: "x" } }) })
    : r.continue()));
  await page.getByRole("button", { name: "행 추가" }).click();
  await save.click();
  await expect(g.getByLabel("새 행 1 일련번호")).toHaveAttribute("aria-invalid", "true");
  await expect(g.getByRole("alert")).toContainText("이미 쓰인 일련번호예요.");
  await page.unroute("**/rows");

  // 저장하지 않은 행이 있는 채 프로젝트를 바꾸려 하면 묻고, 취소하면 그대로다
  await page.getByRole("combobox", { name: /^프로젝트/ }).selectOption("");
  const ask = page.getByRole("dialog", { name: /^저장하지 않은 행 \d+개를 버릴까요\?$/ });

  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(g.getByLabel("새 행 1 일련번호")).toBeVisible();
});

// AT-193 (A-145, T47): 저장된 행은 잠겨 있고 수정으로 풀어 고치면 새 버전
test("저장된 행은 잠겨 있고 수정으로 풀어 저장하면 새 버전이 된다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await createProject(page, { code: "LOCK1", name: "잠금 시험" });
  await openProject(page, "LOCK1 · 잠금 시험");
  await makeTable(page, "잠금", "K");
  await page.getByRole("switch", { name: "g", exact: true }).click();
  await addNamedColumn(page, "점도");
  await page.getByRole("button", { name: "행 추가" }).click();
  await grid(page).getByLabel("새 행 1 점도").fill("10");
  await page.getByRole("button", { name: "저장", exact: true }).click();

  const cell = grid(page).getByLabel("LOCK1-K-001 점도");

  await expect(cell).toHaveValue("10");
  await expect(cell).toHaveAttribute("readonly", "");
  await expect(grid(page).getByLabel("LOCK1-K-001 비고")).toHaveAttribute("readonly", "");

  await grid(page).getByRole("button", { name: "LOCK1-K-001 수정" }).click();
  await expect(cell).toBeEditable();
  await expect(grid(page).getByRole("button", { name: "LOCK1-K-001 저장" })).toBeDisabled(); // 값이 같으면 꺼짐
  await expect(grid(page).getByRole("button", { name: "LOCK1-K-001 취소" })).toBeVisible();
  await cell.fill("20");
  await grid(page).getByRole("button", { name: "LOCK1-K-001 취소" }).click();
  await expect(cell).toHaveValue("10");
  await expect(cell).toHaveAttribute("readonly", "");

  await grid(page).getByRole("button", { name: "LOCK1-K-001 수정" }).click();
  await cell.fill("20");
  await grid(page).getByRole("button", { name: "LOCK1-K-001 저장" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("LOCK1-K-001 저장했어요.");
  await expect(grid(page).getByRole("row").filter({ has: page.getByRole("rowheader", { name: "LOCK1-K-001" }) })).toContainText("v2");
  await expect(grid(page).getByLabel("LOCK1-K-001 점도")).toHaveAttribute("readonly", "");

  await grid(page).getByRole("button", { name: "LOCK1-K-001 복사" }).click();
  await expect(grid(page).getByLabel("LOCK1-K-002 점도")).toHaveValue("20");

  // 붙여넣기 구역: 단위 버튼 없음, 설명 툴팁은 두 줄
  const paste = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: /^기존 시트 붙여넣기/ }) });

  await expect(page.getByRole("group", { name: "붙여넣기 단위" })).toHaveCount(0);
  await expect(paste.locator("small.caption")).toHaveCount(0);
  await paste.getByRole("button", { name: "설명" }).hover();
  const tip = paste.getByRole("tooltip");

  await expect(tip).toContainText("엑셀에서 첫 행(열 이름)부터 표를 복사해 붙여넣으세요.");
  await expect(tip).toContainText("비고에 들어가요.");
  expect((await tip.evaluate((e) => (/* SAFETY: 툴팁은 HTML 요소다. */ e as HTMLElement).innerText)).split("\n")).toHaveLength(2);

  // 소유자가 아닌 Author에게는 쓰기 버튼이 없다
  const other = await (await browser.newContext()).newPage();

  await loginAs(other, E2E_MEMBER);
  await openProject(other, "LOCK1 · 잠금 시험");
  await expect(grid(other).getByLabel("LOCK1-K-001 점도")).toHaveValue("20");
  await expect(other.getByRole("button", { name: "LOCK1-K-001 수정" })).toHaveCount(0);
  await expect(other.getByRole("button", { name: "행 추가" })).toHaveCount(0);
});

// A-208: 프로젝트를 고르기 전에는 프로젝트 카드(코드·이름·배합표 수), 누르면 그 프로젝트 배합표가 열린다
test("배합표 첫 화면은 프로젝트 카드이고 누르면 그 프로젝트 배합표가 열린다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "CARD1", name: "카드 시험" })).json.data.id;

  await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "상도", role: "상도", code: "U" });
  await page.goto("/#/formulations");

  const card = page.getByRole("list", { name: "프로젝트 고르기" }).getByRole("button", { name: /^CARD1 카드 시험/ });

  await expect(card).toContainText("배합표 1개");
  await card.click();
  await expect(page.getByRole("combobox", { name: "프로젝트" })).toHaveValue(pid);
  await expect(page.getByRole("list", { name: "프로젝트 고르기" })).toHaveCount(0);
});
