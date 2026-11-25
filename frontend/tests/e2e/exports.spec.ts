import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, decideVia, loginAs, setRoles, submitVia, openShare } from "./helpers";

test("특정 버전 링크로 같은 스냅샷을 열고, 내보내기를 만든다", async ({ browser }) => {
  const writer = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await loginAs(writer, E2E_USER);
  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);

  const users = (await apiCall(writer, "GET", "/users")).json.data;
  const m = users.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  await setRoles(writer, E2E_MEMBER.login, { approver: true });
  const created = (await apiCall(writer, "POST", "/notes", { work_date: "2026-05-01" })).json.data;

  const saved = (await apiCall(writer, "PATCH", `/notes/${created.note_id}/draft`, {
    __ifMatch: created.etag, title: "내보낼 기록", result_summary: "결과 980",
    no_experiments: true,
  })).json.data;

  await submitVia(writer, created.note_id, saved.draft_version, m.id);
  await decideVia(member, created.draft.display_number, "APPROVE");
  const revId = (await apiCall(writer, "GET", `/notes/${created.note_id}/revisions`)).json.data[0].id;

  // 특정 버전 링크
  await writer.goto(`/#/notes/${created.note_id}/revisions/${revId}`);
  await expect(writer.getByRole("heading", { level: 1 })).toHaveText("내보낼 기록"); // 이름은 h1(A-206, 첫 판 _V1은 붙이지 않는다)
  await openShare(writer);
  await expect(writer.getByRole("button", { name: "이 버전 링크 복사" })).toBeVisible();

  // 열람은 로그인 사용자 모두에게 열려 있다(AT-086): 검토자 역할을 회수해도 특정 버전 링크가 열린다
  const outsider = await (await browser.newContext()).newPage();
  await loginAs(outsider, E2E_MEMBER);
  await setRoles(writer, E2E_MEMBER.login, { approver: false });
  await outsider.goto(`/#/notes/${created.note_id}/revisions/${revId}`);
  await expect(outsider.getByRole("heading", { level: 1 })).toHaveText("내보낼 기록");

  // 내보내기(AT-159): 글 없는 아이콘 버튼 → 창 → 저장 → 자동 내려받기 → 스낵바
  await expect(writer.getByRole("button", { name: "내보내기 만들기" })).toHaveCount(0);
  await expect(writer.getByText("원본 첨부 포함")).toHaveCount(0);
  const open = writer.getByRole("button", { name: "내려받기" });
  expect(await open.innerText()).toBe(""); // 툴팁은 숨김이라 보이는 글자가 없다
  await open.click();
  const dialog = writer.getByRole("dialog", { name: "내려받기" });
  const box = dialog.getByRole("checkbox", { name: "모든 개정본을 함께" });
  await expect(dialog.getByRole("checkbox")).toHaveCount(1);
  await expect(box).toBeFocused();
  await expect(writer.locator("dialog.modal .modal-foot")).toHaveCSS("border-top-width", "1px");
  await expect(dialog.getByRole("button", { name: "취소" })).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(dialog.getByRole("button", { name: "저장" })).toHaveCSS("background-color", "rgb(31, 95, 176)");
  await box.check();
  const post = writer.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/exports"));
  const download = writer.waitForEvent("download");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog.getByRole("button", { name: "저장" })).toHaveAttribute("aria-busy", "true");
  expect((await post).postDataJSON()).toMatchObject({ include_attachments: true, include_history: true });
  expect((await download).suggestedFilename()).toMatch(/^eln-export-.+\.zip$/);
  await expect(dialog).toBeHidden();
  await expect(writer.getByText("저장됐어요", { exact: true })).toBeVisible();
  await expect(open).toBeFocused();

  // 체크하지 않으면 include_history: false, 원본 첨부는 그대로 true
  await open.click();
  const post2 = writer.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/exports"));
  await dialog.getByRole("button", { name: "저장" }).click();
  expect((await post2).postDataJSON()).toMatchObject({ include_attachments: true, include_history: false });
  await writer.waitForEvent("download");
  await expect(dialog).toBeHidden();
});

// AT-160: 실패·취소·일부 누락
test("내보내기 실패는 배너, 취소·Esc는 확인을 멈추고, 일부 누락은 스낵바에 밝힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const created = (await apiCall(page, "POST", "/notes", { work_date: "2026-05-02" })).json.data;

  const saved = (await apiCall(page, "PATCH", `/notes/${created.note_id}/draft`, {
    __ifMatch: created.etag, title: "내보내기 시험", result_summary: "결과", no_experiments: true,
  })).json.data;

  const users = (await apiCall(page, "GET", "/users")).json.data;
  const m = users.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const member = await (await page.context().browser()!.newContext()).newPage();

  try {
    await loginAs(member, E2E_MEMBER);
    await setRoles(page, E2E_MEMBER.login, { approver: true });
    await submitVia(page, created.note_id, saved.draft_version, m.id);
    await decideVia(member, created.draft.display_number, "APPROVE");
  } finally {
    await setRoles(page, E2E_MEMBER.login, { approver: false });
  }


  type Job = { id: string; status: string; label: string; package_hash: string; error_code: string; complete?: boolean };

  let job: Job = { id: "fake", status: "QUEUED", label: "일반 내보내기", package_hash: "", error_code: "" };
  let polls = 0;

  await page.route("**/api/v1/exports/**", (r) => {
    if (r.request().url().endsWith("/download")) return r.fulfill({ body: "zip", headers: { "content-disposition": 'attachment; filename="eln-export-fake.zip"' } });
    polls += 1;

    return r.fulfill({ json: { data: job } });
  });

  let postDelay = 0;

  await page.route("**/api/v1/exports", async (r) => {
    if (r.request().method() !== "POST") return r.continue();

    await new Promise((res) => setTimeout(res, postDelay));
    await r.fulfill({ status: 201, json: { data: { id: "fake" } } }).catch(() => {});
  });

  await page.goto(`/#/notes/${created.note_id}`);
  const open = page.getByRole("button", { name: "내려받기" });
  const dialog = page.getByRole("dialog", { name: "내려받기" });
  const save = dialog.getByRole("button", { name: "저장" });

  // 실패 → 창 닫힘 + 배너, 내려받기 없음
  job = { ...job, status: "FAILED", error_code: "PERMISSION_REVOKED" };
  let downloads = 0;
  page.on("download", () => { downloads += 1; });
  await open.click();
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("alert").filter({ hasText: "권한이 회수되어 만들지 못했어요." })).toBeVisible();
  expect(downloads).toBe(0);

  // 만드는 중 취소 → 창 닫힘, 그 뒤 상태 요청 없음
  job = { ...job, status: "RUNNING", error_code: "" };
  await open.click();
  await save.click();
  await expect(save).toHaveAttribute("aria-busy", "true");
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await page.waitForTimeout(300);
  const after = polls;
  await page.waitForTimeout(2200);
  expect(polls).toBe(after);
  expect(downloads).toBe(0);

  // Esc도 취소
  await open.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();

  // 일부 누락
  job = { ...job, status: "SUCCEEDED", complete: false };
  await open.click();
  await save.click();
  await expect(page.getByText("저장됐어요. 일부 항목은 빠졌어요.")).toBeVisible();
  await expect(dialog).toBeHidden();

  // 만들기 요청이 가는 중 취소 → 첫 상태 요청도 보내지 않는다
  job = { ...job, status: "RUNNING", complete: undefined };
  postDelay = 800;
  const before = polls;
  await open.click();
  await save.click();
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog).toBeHidden();
  await page.waitForTimeout(1800);
  expect(polls).toBe(before);
});
