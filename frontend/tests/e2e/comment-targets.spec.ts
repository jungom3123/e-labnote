import { expect, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs } from "./helpers";

// T53-b — 실험·티켓 댓글(A-220): 보고서 의견과 같은 스레드
test("실험과 티켓에 댓글을 남기고 고친다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "CMT1", name: "댓글 화면" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "댓글 실험" })).json.data;

  expect((await apiCall(page, "POST", "/tickets", { project_id: pid, title: "댓글 티켓" })).status).toBe(201);

  for (const hash of [`#/experiments/${exp.id}`, "#/tickets/CMT1-1"]) {
    await page.goto(`/${hash}`);
    const thread = page.getByRole("region", { name: "댓글", exact: true });

    await thread.getByRole("textbox", { name: "새 댓글" }).fill("확인했어요");
    await thread.getByRole("button", { name: "댓글 남기기" }).click();
    const item = thread.getByRole("list", { name: "댓글 목록" }).getByRole("listitem");

    await expect(item).toHaveCount(1);
    await expect(item).toContainText("확인했어요");
    await item.getByRole("button", { name: "수정" }).click();
    await thread.getByRole("textbox", { name: "의견 수정" }).fill("다시 확인했어요");
    await thread.getByRole("button", { name: "수정 저장" }).click();
    await expect(item).toContainText("다시 확인했어요");
    await expect(thread.getByRole("combobox", { name: "대상 버전" })).toHaveCount(0); // 보고서 의견만 버전을 고른다
  }
});
