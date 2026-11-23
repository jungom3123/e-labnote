import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen, setRoles, openProjectDialog, openUser } from "./helpers";

test("폴더·프로젝트를 만들고 이동해도 코드가 유지되며 보관할 수 있다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "프로젝트");
  await expect(page.getByRole("button", { name: /공통 업무/ })).toBeVisible();

  // A-209: 폴더 추가·새 프로젝트는 제목 줄 버튼 → 창, 프로젝트는 표(코드·이름·폴더)
  const folder = await openProjectDialog(page, "폴더 추가");

  await folder.getByLabel("새 폴더 이름").fill("분석팀");
  await folder.getByRole("button", { name: "추가", exact: true }).click();
  await expect(folder).toHaveCount(0);

  const make = await openProjectDialog(page, "새 프로젝트");

  await make.getByLabel("프로젝트 코드").fill("E2E001");
  await make.getByLabel("프로젝트 이름").fill("시험 프로젝트");
  await make.getByLabel("생성 위치").selectOption({ label: "분석팀" });
  await make.getByRole("button", { name: "프로젝트 만들기" }).click();
  await expect(make).toHaveCount(0);

  const table = page.getByRole("table", { name: "프로젝트" });
  const row = table.getByRole("row", { name: /E2E001/ });

  await expect(row.getByRole("cell").nth(2)).toHaveText("분석팀");
  await page.getByLabel("폴더", { exact: true }).first().selectOption({ label: "분석팀" }); // 표 위 폴더 거르기
  await expect(table.getByRole("row")).toHaveCount(2); // 머리 행 + E2E001
  await page.getByLabel("폴더", { exact: true }).first().selectOption({ label: "전체" });

  await table.getByRole("button", { name: /E2E001/ }).click();
  const detail = page.getByRole("region", { name: "프로젝트 상세" });
  await detail.getByLabel("폴더").selectOption({ label: "미분류" });
  await detail.getByRole("button", { name: "폴더 이동" }).click();
  await expect(row.getByRole("cell").nth(2)).toHaveText("미분류");
  await expect(detail).toContainText("E2E001");

  await detail.getByRole("button", { name: "보관" }).click();
  const archive = page.getByRole("dialog", { name: /프로젝트를 보관할까요/ });

  await archive.getByLabel("상태 변경 사유").fill("과제 보관");
  await archive.getByRole("button", { name: "보관" }).click();
  await expect(detail).toContainText("보관");
  await expect(detail.getByRole("button", { name: "종료" })).toHaveCount(0);
});

test("관리자는 작성 중 노트를 내용 없이 번호로 보고 다른 Author에게 인계한다 (AT-051)", async ({ browser }) => {
  const admin = await (await browser.newContext()).newPage();
  await loginAs(admin, E2E_USER);
  await setRoles(admin, E2E_MEMBER.login, { author: true }); // 인계 후보는 Author
  const created = (await apiCall(admin, "POST", "/notes", { work_date: "2026-05-01" })).json.data;
  await apiCall(admin, "PATCH", `/notes/${created.note_id}/draft`, { __ifMatch: created.etag, title: "숨겨야 할 초안 제목" });

  // 프로젝트 화면에는 인계 구역이 없다(T48-o). 사용자·권한 화면의 `초안 인계 N` 창에서 넘긴다
  await openScreen(admin, "프로젝트");
  await expect(admin.getByRole("region", { name: /담당 인계/ })).toHaveCount(0);
  await openScreen(admin, "사용자·권한");
  const row = await openUser(admin, E2E_USER.display); // 편집 창 안(A-210)
  const open = row.getByRole("button", { name: `${E2E_USER.display} 초안 인계` });
  const before = Number(((await open.textContent()) ?? "").replace(/\D/g, ""));

  await open.click();
  const dlg = admin.getByRole("dialog", { name: new RegExp(`${E2E_USER.display} 초안 인계`) });
  const box = dlg.getByRole("form", { name: created.draft.display_number });
  await expect(dlg).not.toContainText("숨겨야 할 초안 제목");
  await box.getByLabel("새 담당자").selectOption({ label: E2E_MEMBER.display });
  await box.getByLabel("인계 사유").fill("담당 변경");
  await box.getByRole("button", { name: "인계" }).click();
  await expect(box).toHaveCount(0);
  await dlg.getByRole("button", { name: "닫기" }).click();
  await expect(dlg).toHaveCount(0);

  const after = row.getByRole("button", { name: `${E2E_USER.display} 초안 인계` });

  await expect(after).toHaveCount(before > 1 ? 1 : 0);

  if (before > 1) await expect(after).toHaveText(`초안 인계 ${before - 1}`);

  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);
  const got = (await apiCall(member, "GET", `/notes/${created.note_id}/draft`)).json.data;

  expect((await apiCall(member, "PATCH", `/notes/${created.note_id}/draft`, { __ifMatch: got.etag, title: "인계 후 이어 씀" })).status).toBe(200);
});

// AT-090: 프로젝트는 누구나 만들지만 역할은 생기지 않는다. Author는 어느 프로젝트에든 쓴다. 상태 변경은 Manager만.
test("프로젝트를 만들어도 역할은 생기지 않고, Author는 어느 프로젝트에든 쓴다. 보관은 Manager만 보인다", async ({ page }) => {
  const admin = await (await page.context().browser()!.newContext()).newPage();
  await loginAs(admin, E2E_USER);
  // 앞선 spec 상태와 무관하게 Approver(Manager 아님)에서 시작한다
  await setRoles(admin, E2E_MEMBER.login, { manager: false, approver: true });
  await loginAs(page, E2E_MEMBER);
  await openScreen(page, "프로젝트");
  const make = await openProjectDialog(page, "새 프로젝트");

  await make.getByLabel("프로젝트 코드").fill("OPEN1");
  await make.getByLabel("프로젝트 이름").fill("누구나 생성");
  await make.getByRole("button", { name: "프로젝트 만들기" }).click();
  await page.getByRole("table", { name: "프로젝트" }).getByRole("button", { name: /OPEN1/ }).click();
  const detail = page.getByRole("region", { name: "프로젝트 상세" });
  await expect(detail.getByRole("button", { name: /^(보관|복원)$/ })).toHaveCount(0);

  const caps = (await apiCall(page, "GET", "/me/capabilities")).json.data;
  expect(caps.roles).toEqual({ manager: false, approver: true, author: false });
  expect((await apiCall(page, "POST", "/notes", { work_date: "2026-05-02" })).status).toBe(403);

  await setRoles(admin, E2E_MEMBER.login, { author: true }); // 이후 spec을 위해 Author로 복원
  expect((await apiCall(page, "POST", "/notes", { work_date: "2026-05-02" })).status).toBe(201);
});

// A-127: 이름 먼저·코드 다음, 코드는 영문 대문자·숫자만(소문자는 자동 대문자, 그 밖의 글자는 경고·빨간 칸), 배합번호 형식의 '기본'은 펼친 목록에서만
test("새 프로젝트 폼은 이름이 코드보다 먼저이고 코드는 영문 대문자·숫자만 받는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "프로젝트");
  const form = await openProjectDialog(page, "새 프로젝트");

  await expect(form.locator("label")).toContainText([/^이름/, /^코드/]);

  const code = form.getByLabel("프로젝트 코드");
  await code.pressSequentially("ab12");
  await expect(code).toHaveValue("AB12");
  await expect(code).not.toHaveAttribute("aria-invalid", "true");

  await code.pressSequentially("-가 ");
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByText("영문 대문자와 숫자만 쓸 수 있어요.")).toBeVisible();
  expect(await code.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe("rgb(168, 50, 42)");
  await expect(form.getByRole("button", { name: "프로젝트 만들기" })).toBeDisabled();

  await code.fill("AB12");
  await expect(code).not.toHaveAttribute("aria-invalid", "true");

  const format = form.getByLabel("배합번호 형식");
  await expect(format.locator("option:checked")).toHaveText("약어-일련번호");
  await expect(format.locator('optgroup[label="기본"] > option')).toHaveText(["약어-일련번호"]);
});
