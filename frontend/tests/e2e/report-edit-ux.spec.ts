import { expect, type Locator, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, newReport } from "./helpers";

// A-123: 보고서 편집 탭 이름·머리 버튼 순서·결과 상태 없음·본문 도구 아이콘과 툴팁
test("보고서 편집은 탭 이름이 '보고서 작성'이고 머리 버튼이 목록으로·삭제·임시 저장·제출 순이며 결과 상태 칸이 없다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);

  await expect(page.getByRole("tablist", { name: "열린 화면" }).getByRole("tab", { selected: true })).toHaveText("보고서 작성");
  await expect(card.locator("header .actions").locator("a, button")).toHaveText(["목록으로", "삭제", "임시 저장", "제출"]);
  await expect(card.getByRole("combobox", { name: "결과 상태" })).toHaveCount(0);
});

test("본문 도구는 모두 아이콘 버튼이고 마우스를 올리면 이름 툴팁이 보인다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const tools = card.getByRole("toolbar", { name: "본문 서식" });

  // A-204: 도구 줄은 본문 상자 안 맨 위, 버튼은 테두리 없음, 묶음 사이 구분선(불러오기 | 소제목 | 목록 | 첨자 | 표)
  const wrap = card.locator(".rich-body-wrap");

  expect(await wrap.evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe("1px");
  expect(await card.locator(".rich-body").evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe("0px");
  expect(await tools.getByRole("button", { name: "소제목" }).evaluate((e) => getComputedStyle(e).borderTopColor)).toBe("rgba(0, 0, 0, 0)");
  await expect(tools.locator(".tool[data-group-start]")).toHaveCount(4);

  await card.getByRole("textbox", { name: "본문" }).click();
  await tools.getByRole("button", { name: "표 삽입" }).click();

  for (const name of ["소제목", "표 삽입", "행 추가", "열 추가", "행 삭제", "열 삭제", "표 삭제", "셀 병합", "병합 풀기", "서식 지우기"]) {
    const button = tools.getByRole("button", { name, exact: true });

    await expect(button.locator("svg")).toHaveCount(1);
    await button.hover();
    await expect(button.getByRole("tooltip")).toBeVisible();
    await expect(button.getByRole("tooltip")).toHaveText(name);
  }
});

// A-124: 머리 아래 구분선·구역 간격·포함한 실험 구역 정리·불러오기 버튼 두 개
test("보고서 머리 아래에 구분선이 있고 포함한 실험 구역은 제목 글자와 왼쪽 선 없이 불러오기 버튼과 없음 체크를 한 줄에 둔다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const included = card.getByRole("region", { name: "포함한 실험" });

  const groups = card.locator(".panel.form-groups");

  expect(await groups.evaluate((p) => getComputedStyle(p).borderTopWidth)).toBe("1px");
  expect(await groups.evaluate((p) => getComputedStyle(p).rowGap)).toBe("32px");
  await expect(included.getByText("포함한 실험", { exact: true })).toHaveCount(0);
  expect(await included.evaluate((s) => getComputedStyle(s).borderLeftWidth)).toBe("0px");
  await expect(included.locator(".field-label")).toHaveText("실험"); // 제목·결과 요약과 같은 라벨 위계
  // A-205: 빈 상태는 점선 칸(아이콘 + 안내 + 글자 버튼), 실험 없음 체크는 칸 아래 따로
  const empty = included.locator(".included-empty");

  await expect(empty).toContainText("실험을 아직 고르지 않았어요");
  await expect(empty.getByRole("button", { name: "실험 불러오기" })).toHaveText("실험 불러오기");
  expect(await empty.evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe("dashed");
  await expect(empty.getByRole("checkbox", { name: "실험 없음" })).toHaveCount(0);
  await expect(included.getByRole("checkbox", { name: "실험 없음" })).toBeVisible();
  await expect(included.getByRole("button")).toHaveText(["실험 불러오기"]);
  await expect(card.getByRole("button", { name: "배합표 불러오기" })).toBeVisible();
  await expect(included.getByRole("button", { name: "배합표 불러오기" })).toHaveCount(0); // 본문 구역에 있다
  await expect(card.getByRole("button", { name: "배합표에서 불러오기" })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "실험 넣기" })).toHaveCount(0);
});

// A-126: 실험·배합표 불러오기 아이콘 버튼, 마법사 제목은 현재 단계 이름
test("불러오기 버튼은 글자 없는 아이콘이고 툴팁이 뜨며 배합표 불러오기는 본문 도구 모음의 맨 앞이다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const exp = card.getByRole("region", { name: "포함한 실험" }).getByRole("button", { name: "실험 불러오기" });
  const tools = card.getByRole("toolbar", { name: "본문 서식" });
  const table = tools.getByRole("button", { name: "배합표 불러오기" });

  await expect(exp).toHaveText("실험 불러오기"); // 빈 상태에서는 점선 칸의 글자 버튼(A-205)

  for (const [button, text] of [[table, "배합표 불러오기"]] as const) {
    await expect(button.locator("svg")).toHaveCount(1);
    await expect(button.getByRole("tooltip")).toBeHidden();
    await button.hover();
    await expect(button.getByRole("tooltip")).toBeVisible();
    await expect(button.getByRole("tooltip")).toHaveText(text);
    await page.mouse.move(0, 0);
    await expect(button.getByRole("tooltip")).toBeHidden(); // 평소 보이는 글자 없음
  }

  await expect(tools.getByRole("button").first()).toHaveAccessibleName("배합표 불러오기");
  await expect(card.locator("div:has(> span.field-label:text-is('본문')) > button")).toHaveCount(0); // 에디터 아래 옛 글자 버튼은 없다
  await card.getByRole("textbox", { name: "본문" }).click();
  await page.keyboard.press("Alt+F10");
  await expect(table).toBeFocused();

  // 마법사: 보이는 제목은 현재 단계 이름, 단계 표시·안내 문구는 없다
  await exp.click();
  const dialog = page.getByRole("dialog", { name: "실험 내용 발췌" });

  await expect(dialog.getByRole("heading", { name: "실험 검색" })).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "실험 검색" })).toBeVisible();
  await expect(dialog.locator(".sr-only")).toHaveText("실험 검색"); // 콤보박스 이름은 숨김 라벨, 보이는 글자는 제목 하나뿐
  await expect(dialog.getByText("제출한 실험만 넣을 수 있어요.")).toHaveCount(0);
  await expect(dialog.getByText(/\d \/ \d/)).toHaveCount(0);
  await expect(dialog.getByRole("heading", { name: "실험 내용 발췌" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "취소" }).click();

  await table.click();
  const wiz = page.getByRole("dialog", { name: "배합표에서 불러오기" });

  await expect(wiz.getByRole("heading", { name: "배합표 찾기" })).toBeVisible();
  await expect(wiz.getByRole("combobox", { name: "배합표 프로젝트" })).toBeVisible();
  await expect(wiz.getByText(/\d \/ \d/)).toHaveCount(0);
  await expect(wiz.getByText("배합표 프로젝트")).toHaveCount(0); // 보이는 라벨 없음
  await expect(wiz.getByRole("heading", { name: "배합표에서 불러오기" })).toHaveCount(0);
});

test("한 보고서에 제출한 실험을 여러 개 넣을 수 있다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const p = (await createProject(page, { code: "MUL1", name: "여러 실험" })).json.data.id;
  const codes: string[] = [];

  for (const title of ["첫 실험", "둘째 실험"]) {
    const exp = (await apiCall(page, "POST", "/experiments", { project_id: p, work_date: "2026-06-01", title })).json.data;
    const v = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data.row_version;

    expect((await apiCall(page, "POST", `/experiments/${exp.id}/submit`, { expected_row_version: v })).status).toBe(200);
    codes.push(String(exp.code));
  }

  const card = await newReport(page);
  const included = card.getByRole("region", { name: "포함한 실험" });

  for (const code of codes) {
    await included.getByRole("button", { name: "실험 불러오기" }).click();
    const dialog = page.getByRole("dialog", { name: "실험 내용 발췌" });

    await dialog.getByRole("combobox", { name: "실험 검색" }).fill(code);
    await dialog.getByRole("option", { name: new RegExp(`^${code} ·`) }).click();
    await dialog.getByRole("button", { name: "다음" }).click();
    await dialog.getByRole("button", { name: "다음" }).click();
    await dialog.getByRole("button", { name: "목록에만 넣기" }).click();
    await expect(dialog).toHaveCount(0);
  }

  for (const code of codes) {
    await expect(included).toContainText(code);
  }

  await expect(included.getByRole("button", { name: / 빼기$/ })).toHaveCount(2); // 실험마다 자기 빼기 버튼
});

// 표 옮기기: 도구 모음 아이콘(끌기 대안)과 손잡이 끌기
const order = (body: Locator) =>
  body.evaluate((el) => [...el.children].map((c) => (c.tagName === "TABLE" || c.querySelector("table") ? "표" : c.textContent?.trim() || "빈 문단")));

test("본문의 표를 도구 모음 아이콘과 손잡이 끌기로 위아래로 옮기고 순서가 저장된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const body = card.getByRole("textbox", { name: "본문" });
  const tools = card.getByRole("toolbar", { name: "본문 서식" });
  const up = tools.getByRole("button", { name: "표 위로 옮기기" });
  const down = tools.getByRole("button", { name: "표 아래로 옮기기" });

  await expect(up).toHaveCount(0); // 표 밖에서는 없다
  await body.click();
  await page.keyboard.type("AAA");
  await page.keyboard.press("Enter");
  await page.keyboard.type("BBB");
  await tools.getByRole("button", { name: "표 삽입" }).click();
  expect(await order(body)).toEqual(["AAA", "BBB", "표", "빈 문단"]);
  await expect(down).toBeEnabled();

  await up.hover();
  await expect(up.getByRole("tooltip")).toHaveText("표 위로 옮기기");
  await up.click();
  expect(await order(body)).toEqual(["AAA", "표", "BBB", "빈 문단"]);
  await up.click();
  expect(await order(body)).toEqual(["표", "AAA", "BBB", "빈 문단"]);
  await expect(up).toBeDisabled(); // 맨 위
  await down.click();
  expect(await order(body)).toEqual(["AAA", "표", "BBB", "빈 문단"]);

  // 손잡이: 표 위에 올리면 보이고 툴팁이 뜬다
  const grip = card.getByRole("button", { name: "표 옮기기" });

  await body.locator("table").hover();
  await expect(grip).toBeVisible();
  await grip.hover();
  await expect(grip.getByRole("tooltip")).toHaveText("표 옮기기");

  // BBB 뒤(마지막 빈 문단 앞)로 끌어 놓는다
  const g = (await grip.boundingBox())!;
  const last = (await body.locator("> *").last().boundingBox())!;

  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + 20, last.y + 2, { steps: 8 });
  await expect(card.locator(".table-drop-line")).toBeVisible();
  await page.mouse.up();
  await expect(card.locator(".table-drop-line")).toHaveCount(0);
  expect(await order(body)).toEqual(["AAA", "BBB", "표", "빈 문단"]);

  // 맨 위로 끌어 놓는다
  await body.locator("table").hover();
  const g2 = (await grip.boundingBox())!;
  const first = (await body.locator("> *").first().boundingBox())!;

  await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2);
  await page.mouse.down();
  await page.mouse.move(g2.x + 20, first.y + 2, { steps: 8 });
  await page.mouse.up();
  expect(await order(body)).toEqual(["표", "AAA", "BBB", "빈 문단"]);

  await expect(card.getByRole("status")).toHaveText("서버 저장 완료", { timeout: 8000 });
  await page.reload();
  const again = page.getByRole("article", { name: /^보고서 / }).getByRole("textbox", { name: "본문" });

  await expect(again.locator("table")).toBeVisible();
  expect(await order(again)).toEqual(["표", "AAA", "BBB", "빈 문단"]);
});

// A-128: 작성 중 보고서 삭제는 사유 없이 확인 창(문구 + 왼쪽 아래 흰 취소 + 오른쪽 아래 빨간 삭제)으로만 묻는다
test("작성 중인 보고서는 삭제 확인 창으로 사유 없이 삭제한다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const card = await newReport(page);
  const number = (await card.getAttribute("aria-label"))!.replace("보고서 ", "") /* 번호는 h1이 아니라 경로 줄(A-203) */;

  // A-203: h1은 제목(비면 제목 없음), 번호는 위 경로 줄, 저장 상태는 배지가 아닌 보조 글자, 머리는 위에 붙는다
  await expect(card.locator(".page-head .crumb")).toContainText(number);
  await expect(card.locator(".page-head [role=status]")).not.toHaveClass(/badge/);
  expect(await card.locator(".page-head").evaluate((e) => getComputedStyle(e).position)).toBe("sticky");

  await card.locator("header").getByRole("button", { name: "삭제" }).click();
  const dialog = page.getByRole("dialog", { name: "작성중인 보고서를 삭제할까요?" });

  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(dialog.getByRole("button")).toHaveText(["취소", "삭제"]);
  const [cancel, remove] = [dialog.getByRole("button", { name: "취소" }), dialog.getByRole("button", { name: "삭제" })];
  const [c, r, d] = await Promise.all([cancel.boundingBox(), remove.boundingBox(), dialog.boundingBox()]);

  expect(c!.x - d!.x).toBeLessThan(d!.x + d!.width - (c!.x + c!.width)); // 취소는 왼쪽
  expect(d!.x + d!.width - (r!.x + r!.width)).toBeLessThan(r!.x - d!.x); // 삭제는 오른쪽
  expect(await cancel.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await remove.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual(["rgb(168, 50, 42)", "rgb(255, 255, 255)"]);

  await cancel.click();
  await expect(dialog).toBeHidden();
  await card.locator("header").getByRole("button", { name: "삭제" }).click();
  await remove.click();
  await page.waitForURL(/#\/daily$/);
  await expect(page.getByText(number, { exact: true })).toHaveCount(0);
});
