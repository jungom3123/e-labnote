import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, newReport, openScreen } from "./helpers";

const DANGER = "rgb(168, 50, 42)";
const HELP = "M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3"; // ? 아이콘
const INFO = "M12 11v5"; // i 아이콘

// AT-197 (A-149, T47): 툴팁 아이콘은 둘 — 사용 방법은 ?(설명), 덧붙이는 정보는 i(정보)
test("툴팁 아이콘은 설명(?)과 정보(i) 둘로 나뉘고 서로 그림·이름·종류가 다르다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "TIP1", name: "툴팁 시험" })).json.data.id;

  expect((await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "표", code: "T" })).status).toBe(201);

  // 정보: 사용자·권한 화면 머리. 설명: 같은 화면의 이니셜
  await openScreen(page, "사용자·권한");
  const info = page.locator(".page-head").getByRole("button", { name: "정보" });
  const initials = page.getByRole("region", { name: "계정 추가" }).getByRole("button", { name: "설명" });

  await expect(info).toHaveAttribute("data-kind", "info");
  await expect(initials).toHaveAttribute("data-kind", "help");
  expect(await info.locator("svg").innerHTML()).toContain(INFO);
  expect(await initials.locator("svg").innerHTML()).toContain(HELP);
  expect(await info.locator("svg").innerHTML()).not.toBe(await initials.locator("svg").innerHTML());

  // 포커스로 보이고 Esc로 닫힌다(그대로)
  await info.focus();
  await expect(page.getByRole("tooltip", { name: /Manager는 사용자·권한·서버 관리/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip", { name: /Manager는/ })).toBeHidden();

  // 설명: 배합표의 붙여넣기 구역
  await openScreen(page, "배합표");
  await page.getByLabel("프로젝트").selectOption({ label: "TIP1 · 툴팁 시험" });
  const paste = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: /^기존 시트 붙여넣기/ }) }).getByRole("button", { name: "설명" });

  await expect(paste).toHaveAttribute("data-kind", "help");
  expect(await paste.locator("svg").innerHTML()).toContain(HELP);
});

// AT-198 (A-151, T47): 필수 칸은 라벨 뒤 빨간 *, 선택 칸에는 아무것도 없다
test("필수 칸의 라벨 뒤에 빨간 *가 붙고 칸 이름에는 섞이지 않는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "REQ1", name: "필수 시험" })).json.data.id;

  expect((await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "표", code: "R" })).status).toBe(201);

  await openScreen(page, "프로젝트");
  const name = page.getByRole("textbox", { name: "프로젝트 이름", exact: true }); // 이름에 * 가 섞이면 찾지 못한다

  await expect(name).toBeVisible();
  expect(await name.evaluate((el) => getComputedStyle(el.closest("label")!, "::after").content)).toContain("*");
  expect(await name.evaluate((el) => getComputedStyle(el.closest("label")!, "::after").color)).toBe(DANGER);
  expect(await page.getByLabel("생성 위치").evaluate((el) => getComputedStyle(el.closest("label")!, "::after").content)).not.toContain("*"); // 선택 칸

  for (const label of ["프로젝트 이름", "프로젝트 코드"]) {
    expect(await page.getByLabel(label, { exact: true }).evaluate((el: HTMLInputElement) => el.required || el.getAttribute("aria-required") === "true")).toBe(true);
  }

  // 표 창: 이름·약어는 필수, 역할은 선택
  await openScreen(page, "배합표");
  await page.getByRole("combobox", { name: /^프로젝트/ }).selectOption({ label: "REQ1 · 필수 시험" }); // 열린 `프로젝트` 탭 버튼과 겹치지 않게
  await page.getByRole("button", { name: "배합표 추가" }).click();
  const dialog = page.getByRole("dialog", { name: "배합표 추가" });

  await expect(dialog.getByLabel("배합표 이름")).toHaveAttribute("aria-required", "true");
  await expect(dialog.getByLabel("표 약어")).toHaveAttribute("aria-required", "true");
  expect(await dialog.getByLabel("역할", { exact: true }).evaluate((el) => getComputedStyle(el.closest("label")!, "::after").content)).not.toContain("*");
  await dialog.getByRole("button", { name: "취소" }).click();

  // 표 단위
  await expect(page.getByLabel("단위")).toHaveAttribute("aria-required", "true");

  // 보고서의 제목·결과 요약
  const card = await newReport(page);

  await expect(card.getByLabel("제목", { exact: true })).toHaveAttribute("aria-required", "true");
  await expect(card.getByLabel("결과 요약")).toHaveAttribute("aria-required", "true");
});
