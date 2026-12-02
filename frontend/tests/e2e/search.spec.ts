import { expect, type Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen, setRoles, submitVia } from "./helpers";

async function submitted(page: Page, reviewerId: string, title: string) {
  const c = (await apiCall(page, "POST", "/notes", { work_date: "2026-06-01" })).json.data;
  const s = (await apiCall(page, "PATCH", `/notes/${c.note_id}/draft`, { __ifMatch: c.etag, title, result_summary: "점도 1200 cP", no_experiments: true })).json.data;

  await submitVia(page, c.note_id, s.draft_version, reviewerId);

  // SAFETY: POST /notes 응답의 draft.display_number는 문자열이다.
  return c.draft.display_number as string;
}

// AT-272(T56): 보고서 찾기는 내 보고서와 같은 조건(검색어·작성자·상태·만든 날)과 같은 표. 검색 전후로 구역이 바뀌지 않고, 작성 중인 보고서는 보이지 않는다
test("보고서 찾기는 제출된 보고서를 표로 보이고 조건을 바꾸면 같은 표가 걸러진다", async ({ page, browser }) => {
  await loginAs(page, E2E_USER);
  await setRoles(page, E2E_MEMBER.login, { approver: true });
  const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const no = await submitted(page, m.id, "찾기 표 첫 보고서");
  const draft = (await apiCall(page, "POST", "/notes", { work_date: "2026-06-01" })).json.data;

  await apiCall(page, "PATCH", `/notes/${draft.note_id}/draft`, { __ifMatch: draft.etag, title: "찾기 표 작성 중" });
  await openScreen(page, "보고서 찾기");

  const table = page.getByRole("table", { name: "보고서" });
  const row = table.getByRole("row", { name: new RegExp(no) });

  await expect(row).toContainText("찾기 표 첫 보고서");
  await expect(row.locator(".badge")).toHaveText("제출");
  await expect(row).toContainText(/\d{4}-\d{2}-\d{2}\s*\d{4}-\d{2}-\d{2}$/); // 만든 날·제출한 날
  await expect(table.getByRole("columnheader")).toHaveText(["고르기", "이름", "상태", "작성자", "만든 날", "제출한 날"]);
  await expect(table).not.toContainText("찾기 표 작성 중");
  // 프로젝트 칸·검색 버튼·검색어 툴팁 없이 검색어 안 안내 글자
  await expect(page.getByLabel("프로젝트")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "검색", exact: true })).toHaveCount(0);
  await expect(page.locator(".page .hint")).toHaveCount(0);
  await expect(page.getByLabel("검색어")).toHaveAttribute("placeholder", "제목·번호·본문");
  await expect(page.getByLabel("상태").locator("option")).toHaveText(["전체", "제출", "승인", "반려"]);

  await page.getByLabel("검색어").fill("없는글자없는글자");
  await expect(page.getByText("조건에 맞는 보고서가 없어요.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "보고서" })).toBeVisible(); // 같은 구역 그대로
  await page.getByLabel("검색어").fill("첫 보고서");
  await expect(row).toBeVisible();
  await page.getByLabel("작성자").selectOption({ label: E2E_USER.display });
  await expect(row).toBeVisible();
  await page.getByLabel("상태").selectOption({ label: "승인" });
  await expect(row).toHaveCount(0);
  await page.getByLabel("상태").selectOption({ label: "전체" });
  await page.getByLabel("만든 날 시작").fill("2099-01-01");
  await expect(row).toHaveCount(0);

  // 역할이 없는 사용자도 제출본은 보고 남의 작성 중 보고서는 보지 못한다(AT-086)
  const other = await (await browser.newContext()).newPage();

  await loginAs(other, E2E_MEMBER);
  await openScreen(other, "보고서 찾기");
  await expect(other.getByRole("table", { name: "보고서" }).getByRole("row", { name: new RegExp(no) })).toBeVisible();
  await expect(other.getByRole("table", { name: "보고서" })).not.toContainText("찾기 표 작성 중");
});
