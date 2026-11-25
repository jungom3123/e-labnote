import { expect, type Locator, test } from "@playwright/test";
import { E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, openScreen } from "./helpers";

type Pick = { name: string; text: string };

/** 파일을 끌어다 놓는 것과 같은 이벤트를 영역에 보낸다. */
async function drag(zone: Locator, files: Pick[], events: string[]) {
  const dt = await zone.page().evaluateHandle((fs) => {
    const d = new DataTransfer();

    for (const f of fs) d.items.add(new File([f.text], f.name, { type: "text/plain" }));

    return d;
  }, files);

  for (const type of events) await zone.dispatchEvent(type, { dataTransfer: dt });
}

// AT-239: 파일 놓는 자리 — 실험 화면의 첨부
test("첨부의 파일 놓는 자리는 놓기·찾아보기·여러 파일·실패 안내를 받는다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  const pid = (await createProject(page, { code: "DZP1", name: "놓는 자리 시험" })).json.data.id;
  const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-05-04", title: "놓기" })).json.data;

  await page.evaluate((id) => { location.hash = `#/experiments/${id}`; }, exp.id);

  const sec = page.getByRole("region", { name: "첨부", exact: true });
  const zone = sec.locator(".dropzone");
  const uploads: string[] = [];

  page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/attachments")) uploads.push(r.url()); });

  await expect(zone).toBeVisible();
  await expect(zone).toContainText("파일을 끌어다 놓거나");
  await expect(zone.getByRole("button", { name: "찾아보기" })).toBeVisible();
  await expect(sec.getByRole("button", { name: "설명" })).toHaveCount(0); // 제목 옆 ? 없음
  await expect(sec.getByRole("button", { name: "정보" })).toHaveCount(1);
  await expect(sec.locator("label", { hasText: /^파일 올리기$/ })).toHaveCount(1);
  await expect(zone.getByLabel(/파일 올리기/)).toHaveCount(1);

  // 크기: 구역 안쪽 폭을 채우고 위아래 여백 32px(구역은 흰 면 + 1px 선 + 안쪽 24px, A-195)
  const [zb, inner] = [(await zone.boundingBox())!, await sec.evaluate((e) => e.clientWidth - parseFloat(getComputedStyle(e).paddingLeft) - parseFloat(getComputedStyle(e).paddingRight))];

  expect(Math.abs(zb.width - inner)).toBeLessThan(2);
  expect(await zone.evaluate((e) => getComputedStyle(e).paddingTop)).toBe("32px");

  // 끌어 오면 색과 글이 바뀌고 떠나면 돌아온다
  await drag(zone, [{ name: "a.txt", text: "a" }], ["dragenter", "dragover"]);
  await expect(zone).toHaveAttribute("data-file-over", "");
  await expect(zone).toContainText("여기에 놓으세요.");
  await drag(zone, [{ name: "a.txt", text: "a" }], ["dragleave"]);
  await expect(zone).not.toHaveAttribute("data-file-over", "");

  // 제목에 놓으면 아무 일도 없다
  await drag(sec.locator("h2"), [{ name: "x.txt", text: "x" }], ["dragover", "drop"]);
  await page.waitForTimeout(300);
  expect(uploads).toHaveLength(0);

  // 놓으면 올라간다
  await drag(zone, [{ name: "하나.txt", text: "하나" }], ["dragenter", "dragover", "drop"]);
  await expect(sec).toContainText("하나.txt");
  await expect(zone).not.toHaveAttribute("data-file-over", "");

  // 찾아보기는 파일 고르는 창을 연다(여러 개 고르기)
  const chooser = page.waitForEvent("filechooser");

  await zone.getByRole("button", { name: "찾아보기" }).click();
  expect((await chooser).isMultiple()).toBe(true);

  // 여러 파일: 차례로 올라가고 실패한 파일만 안내 자리에 줄로 적힌다
  uploads.length = 0;
  await drag(zone, [{ name: "둘.txt", text: "둘" }, { name: "run.exe", text: "MZ" }, { name: "셋.txt", text: "셋" }], ["dragenter", "dragover", "drop"]);
  await expect(sec).toContainText("둘.txt");
  await expect(sec).toContainText("셋.txt");
  await expect(sec.locator("p.field-msg")).toContainText("run.exe: ");
  await expect(sec.locator("p.field-msg")).not.toContainText("둘.txt");
  await expect(sec).not.toContainText("run.exe ·");
  expect(uploads).toHaveLength(2);

  // 라벨로 고르는 기존 방식도 된다
  await sec.getByLabel(/파일 올리기/).setInputFiles({ name: "넷.txt", mimeType: "text/plain", buffer: Buffer.from("넷") });
  await expect(sec).toContainText("넷.txt");
});

// AT-239: 실험·원료 화면의 원본 파일
test("원본 파일의 파일 놓는 자리에 놓으면 올라간다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "실험·원료");

  const panel = page.getByRole("region", { name: "원본 파일" });
  const zone = panel.locator(".dropzone");

  await expect(zone).toContainText("파일을 끌어다 놓거나");
  await expect(panel.getByRole("button", { name: "정보" })).toHaveCount(1);
  await drag(zone, [{ name: "놓은.txt", text: "경도 80" }], ["dragenter", "dragover", "drop"]);
  await expect(panel.getByRole("row", { name: /놓은\.txt/ })).toBeVisible({ timeout: 15000 });
});
