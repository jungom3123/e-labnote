import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, setRoles, submitVia } from "./helpers";

// 1×1 PNG(합성)
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");

// AT-275(T56): 의견 동그라미는 사이드바와 같은 모양(파란 원 + 첫 글자). 설정에서 사진을 올려 동그라미로 잘라 저장하면 지난 의견까지 바뀐다
test("설정에서 올린 사진이 사이드바와 지난 의견의 동그라미에 보이고 지우면 첫 글자로 돌아간다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAs(page, E2E_USER);
  await setRoles(page, E2E_MEMBER.login, { approver: true });
  const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  const c = (await apiCall(page, "POST", "/notes", { work_date: "2026-06-01" })).json.data;
  const s = (await apiCall(page, "PATCH", `/notes/${c.note_id}/draft`, { __ifMatch: c.etag, title: "사진 시험", result_summary: "요약", no_experiments: true })).json.data;

  await submitVia(page, c.note_id, s.draft_version, m.id);
  await apiCall(page, "POST", `/notes/${c.note_id}/comments`, { text: "지난 의견", target_revision_id: null });

  try {
    await page.goto(`/#/notes/${c.note_id}`);
    const comment = page.getByRole("list", { name: "의견 목록" }).getByRole("listitem").first().locator(".avatar");
    const foot = page.locator(".foot-avatar");

    await expect(comment).toHaveText("시");
    expect(await comment.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(await foot.evaluate((e) => getComputedStyle(e).backgroundColor));

    await page.getByRole("complementary", { name: "사이드바" }).getByRole("button", { name: "설정", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "화면 설정" });

    await expect(settings.getByRole("heading", { level: 2 }).first()).toHaveText("사진");
    await expect(settings.getByRole("button", { name: "지우기" })).toHaveCount(0);
    await settings.locator("input[type=file]").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
    const crop = page.getByRole("dialog", { name: "사진 자르기" });

    // 자르기 창의 Esc는 그 창만 닫는다
    await expect(crop.getByRole("button", { name: "저장" })).toBeEnabled();
    await expect(crop.getByRole("alert")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(crop).toHaveCount(0);
    await expect(settings).toBeVisible();

    await settings.locator("input[type=file]").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
    await crop.getByRole("img", { name: /자를 자리/ }).focus();
    await page.keyboard.press("ArrowLeft");
    await crop.getByLabel("확대").fill("2");
    await crop.getByRole("button", { name: "저장" }).click();
    await expect(crop).toHaveCount(0);

    await expect(foot.locator("img")).toHaveAttribute("src", /^data:image\/(webp|jpeg);base64,/);
    await expect(comment.locator("img")).toHaveAttribute("src", /^data:image\/(webp|jpeg);base64,/); // 새로 읽지 않아도 지난 의견이 바뀐다
    await settings.getByRole("button", { name: "지우기" }).click();
    await expect(foot.locator("img")).toHaveCount(0);
    await expect(comment).toHaveText("시");
  } finally {
    await apiCall(page, "PUT", "/me/avatar", { image: null });
  }
});
