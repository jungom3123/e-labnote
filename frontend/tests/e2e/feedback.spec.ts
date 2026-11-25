import { Browser, expect, Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, newReport, openScreen, setRoles, openProjectDialog } from "./helpers";

// AT-155~AT-157: 오류 배너·로딩 버튼·완료 화면(T39)
const banner = (page: Page) => page.getByRole("alert").filter({ has: page.getByRole("button", { name: "새로고침" }) });
const serverError = { status: 500, json: { error: { code: "SERVER", message: "서버 오류가 났어요." } } };

/** 작성자 세션과 검토 권한을 받은 구성원 세션. 끝나면 역할을 되돌린다(같은 DB를 쓰는 뒤 시험을 지키려고). */
async function withReviewer(browser: Browser, run: (writer: Page, member: Page, reviewerId: string) => Promise<void>) {
  const writer = await (await browser.newContext()).newPage();
  const member = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  await loginAs(member, E2E_MEMBER);
  const users = (await apiCall(writer, "GET", "/users")).json.data;
  const reviewerId = users.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login).id;
  await setRoles(writer, E2E_MEMBER.login, { approver: true });

  try {
    await run(writer, member, reviewerId);
  } finally {
    await setRoles(writer, E2E_MEMBER.login, { author: true });
  }
}

/** API로 제출까지 끝낸 노트. 검토 대기 상태다. */
async function submitted(writer: Page, reviewerId: string, title: string) {
  const created = (await apiCall(writer, "POST", "/notes", { work_date: "2026-07-01" })).json.data;
  const saved = (await apiCall(writer, "PATCH", `/notes/${created.note_id}/draft`, { __ifMatch: created.etag, title, result_summary: "1200 cP", no_experiments: true })).json.data;
  const res = await apiCall(writer, "POST", `/notes/${created.note_id}/submissions`, { expected_draft_version: saved.draft_version, reviewer_id: reviewerId });
  expect(res.status).toBe(201);

  // SAFETY: POST /notes 응답의 note_id는 문자열이다.
  return { noteId: created.note_id as string };
}

test("의견 저장 500은 배너로, 새로고침은 탭을 유지하고 저장 안 된 입력은 먼저 묻는다", async ({ browser }) => {
  await withReviewer(browser, async (writer, member, reviewerId) => {
    const { noteId } = await submitted(writer, reviewerId, "배너 시험");
    await member.route("**/api/v1/notes/*/comments", (route) => (route.request().method() === "POST" ? route.fulfill(serverError) : route.continue()));
    await member.goto("/#/search");
    await member.goto(`/#/notes/${noteId}`);
    const comments = member.getByRole("region", { name: "의견" });
    await comments.getByLabel("새 의견").fill("남길 의견");
    await comments.getByRole("button", { name: "의견 남기기" }).click();

    const bar = banner(member);
    await expect(bar).toContainText("서버 오류가 났어요.");
    await expect(bar.getByRole("button", { name: "오류 알림 닫기" })).toBeVisible();
    await expect(comments.getByRole("alert")).toHaveCount(0); // 입력칸 옆에는 오류 글이 없다

    // 저장 안 된 입력이 있어 확인 창이 뜬다. 취소하면 그대로
    let asked = "";
    member.once("dialog", (d) => { asked = d.message(); d.dismiss(); });
    await bar.getByRole("button", { name: "새로고침" }).click();
    expect(asked).toContain("저장하지 않은 입력");
    await expect(comments.getByLabel("새 의견")).toHaveValue("남길 의견");

    // 확인하면 다시 읽히고 열려 있던 탭은 그대로
    const tabs = await member.getByRole("tab").count();
    expect(tabs).toBeGreaterThanOrEqual(2);
    member.once("dialog", (d) => d.accept());
    await Promise.all([member.waitForEvent("load"), bar.getByRole("button", { name: "새로고침" }).click()]);
    await expect(member.getByRole("tab")).toHaveCount(tabs);
    await expect(banner(member)).toHaveCount(0);

    // 닫기
    await member.route("**/api/v1/notes/*/comments", (route) => (route.request().method() === "POST" ? route.fulfill(serverError) : route.continue()));
    const again = member.getByRole("region", { name: "의견" });
    await again.getByLabel("새 의견").fill("다시");
    await again.getByRole("button", { name: "의견 남기기" }).click();
    await expect(banner(member)).toBeVisible();
    await banner(member).getByRole("button", { name: "오류 알림 닫기" }).click();
    await expect(banner(member)).toHaveCount(0);
  });
});

test("입력 오류(422 + fields)는 배너가 아니라 폼 옆에 쓰고 입력값을 지키며, 틀린 암호도 폼 옆이다", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("로그인 아이디").fill(E2E_USER.login);
  await page.getByLabel("암호").fill("wrong-password-1");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByRole("alert")).toHaveText("로그인 정보를 확인하세요.");
  await expect(banner(page)).toHaveCount(0);

  await loginAs(page, E2E_USER);
  await openScreen(page, "프로젝트");

  const make = async () => {
    await openProjectDialog(page, "새 프로젝트");
    await page.getByLabel("프로젝트 코드").fill("FBDUP");
    await page.getByLabel("프로젝트 이름").fill("중복 시험");
    await page.getByRole("button", { name: "프로젝트 만들기" }).click();
  };

  await make();
  await expect(page.getByRole("button", { name: /FBDUP/ })).toBeVisible();

  await make();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  await expect(page.getByLabel("프로젝트 코드")).toHaveValue("FBDUP");
});

test("완료 버튼은 응답이 올 때까지 로딩 버튼이고 요청은 한 번만 간다", async ({ browser }) => {
  await withReviewer(browser, async (writer, member, reviewerId) => {
    const { noteId } = await submitted(writer, reviewerId, "로딩 시험");
    let posts = 0;
    let fail = false;
    await member.route("**/api/v1/notes/*/comments", async (route) => {
      if (route.request().method() !== "POST") return route.continue();

      posts += 1;
      await new Promise((r) => setTimeout(r, 1000));

      return fail ? route.fulfill(serverError) : route.continue();
    });
    await member.goto(`/#/notes/${noteId}`);
    const comments = member.getByRole("region", { name: "의견" });
    await comments.getByLabel("새 의견").fill("한 번만");
    const button = comments.getByRole("button", { name: "의견 남기기" });
    const before = (await button.boundingBox())!.width;
    await button.click();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("aria-busy", "true");
    expect((await button.boundingBox())!.width).toBe(before);
    await button.click({ force: true });
    await button.click({ force: true });
    await expect(comments.getByLabel("새 의견")).toHaveValue("", { timeout: 3000 });
    expect(posts).toBe(1);

    // 실패해도 풀린다
    fail = true;
    await comments.getByLabel("새 의견").fill("실패");
    await button.click();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(banner(member)).toBeVisible({ timeout: 3000 });
    await expect(button).not.toHaveAttribute("aria-busy", "true");
    await expect(button).toBeEnabled();
  });
});

test("제출·승인·반려를 마치면 완료 화면이 약 3초 보이고, 아무 키로 닫힌다", async ({ browser }) => {
  await withReviewer(browser, async (writer, member, reviewerId) => {
    const done = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

    // 보고서 제출: 제출 단추도 로딩 버튼
    await writer.route("**/api/v1/notes/*/submissions", async (route) => {
      await new Promise((r) => setTimeout(r, 800));

      return route.continue();
    });
    const card = await newReport(writer);
    await card.getByLabel("제목", { exact: true }).fill("완료 화면 시험");
    await card.getByRole("checkbox", { name: "실험 없음" }).check();
    await card.getByLabel("결과 요약").fill("1200 cP");
    await card.getByRole("button", { name: "제출" }).click();
    const dialog = writer.getByRole("dialog", { name: "제출 확인" });
    await dialog.getByLabel("검토자").selectOption({ label: `${E2E_MEMBER.display} (${E2E_MEMBER.login})` });
    const send = dialog.getByRole("button", { name: "제출", exact: true });
    await send.click();
    await expect(send).toHaveAttribute("aria-busy", "true");
    const submitDone = done(writer, "[보고서 제출]을 완료했어요 !");
    await expect(submitDone).toBeVisible();
    await writer.waitForTimeout(2000);
    await expect(submitDone).toBeVisible(); // 2.5초쯤에도 보인다
    await expect(submitDone).toBeHidden({ timeout: 2500 }); // 3.5초에는 없다

    // 승인: 완료 화면 뒤에도 기존 결과 글이 남는다
    await member.goto("/#/reviews");
    await member.getByRole("button", { name: /V1/ }).first().click();
    await member.getByRole("button", { name: "승인", exact: true }).click();
    await expect(done(member, "[검토 승인]을 완료했어요 !")).toBeVisible();
    await member.keyboard.press("Escape");
    await expect(done(member, "[검토 승인]을 완료했어요 !")).toBeHidden({ timeout: 500 });
    await expect(member.getByRole("status", { name: "검토 결과" })).toHaveText("승인했어요.");

    // 반려: 동작 줄이기에서는 움직임 없이 글자만
    await member.emulateMedia({ reducedMotion: "reduce" });
    await submitted(writer, reviewerId, "반려 시험");
    await member.goto("/#/reviews");
    await member.reload(); // 열려 있는 검토하기 탭은 주소만 바꿔서는 다시 읽지 않는다: 방금 제출한 요청을 보려면 새로 읽는다
    await member.getByRole("button", { name: /V1/ }).first().click();
    await member.getByRole("button", { name: "반려", exact: true }).click();
    await member.getByRole("dialog", { name: "이 개정본을 반려할까요?" }).getByLabel("반려 사유").fill("근거 보완");
    await member.getByRole("dialog", { name: "이 개정본을 반려할까요?" }).getByRole("button", { name: "반려", exact: true }).click();
    const returned = done(member, "[검토 반려]를 완료했어요 !");
    await expect(returned).toBeVisible();
    expect(await returned.evaluate((el) => [el, ...el.querySelectorAll("*")].every((n) => getComputedStyle(n).animationName === "none"))).toBe(true);
  });
});
