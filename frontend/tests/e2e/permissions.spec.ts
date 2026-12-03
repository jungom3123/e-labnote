import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, loginAs, openScreen, openUser, openAddUser } from "./helpers";

const role = (name: string) => ({ name: `${E2E_MEMBER.display} ${name}` });

// AT-091: Manager가 계정의 Author/Approver를 토글하면 새로고침 뒤에도 유지된다.
test("Manager가 사유와 함께 Approver로 바꾸고 새로고침 뒤에도 유지된다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  const card = await openUser(page, E2E_MEMBER.display); // 사람 한 줄 표 → 편집 창(A-210)
  const save = card.getByRole("button", { name: `${E2E_MEMBER.display} 저장` });

  await card.getByRole("button", role("검토자")).click();
  await expect(card.getByRole("button", role("작성자"))).toHaveAttribute("aria-pressed", "false");
  await expect(save).toBeDisabled(); // 사유 필수
  await card.getByLabel(`${E2E_MEMBER.display} 변경 사유`).fill("검토 담당");
  await save.click();
  await expect(page.locator("main").getByRole("status")).toHaveText("저장했어요.");

  await page.reload();
  await openScreen(page, "사용자·권한");
  const again = await openUser(page, E2E_MEMBER.display);
  await expect(again.getByRole("button", role("검토자"))).toHaveAttribute("aria-pressed", "true");
  await expect(again.getByRole("button", role("작성자"))).toHaveAttribute("aria-pressed", "false");
});

test("Manager가 아닌 사용자는 권한 관리 메뉴가 흐리게 막혀 있고 API도 거부된다", async ({ page }) => {
  await loginAs(page, E2E_MEMBER);
  const menu = page.getByRole("navigation", { name: "모든 화면" }).getByRole("link", { name: "사용자·권한" });
  await expect(menu).toHaveAttribute("aria-disabled", "true");
  await menu.dispatchEvent("click"); // aria-disabled는 Playwright가 기다리고, force는 첫 등장 움직임 중 좌표가 빗나가 요소에 직접 보낸다
  await expect(page.getByText("접근 권한이 없는 화면이에요.")).toBeVisible();
  await expect(page).toHaveURL(/\/(#\/)?$/);
  expect(await page.evaluate(async () => (await fetch("/api/v1/users")).status)).toBe(403);
  expect(await page.evaluate(async () => (await fetch("/api/v1/roles")).status)).toBe(403);
});

test("마지막 Manager의 Manager 해제는 서버 문구로 막힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  const card = await openUser(page, E2E_USER.display);

  await card.getByRole("checkbox", { name: `${E2E_USER.display} 관리자` }).uncheck();
  await card.getByLabel(`${E2E_USER.display} 변경 사유`).fill("해제 시도");
  await card.getByRole("button", { name: `${E2E_USER.display} 저장` }).click();
  await expect(page.getByRole("alert")).toContainText("마지막 관리자");
  expect((await apiCall(page, "GET", "/roles")).json.data.users.find((u: { login_name: string }) => u.login_name === E2E_USER.login).manager).toBe(true);
});

// O-25: Manager가 계정을 추가하고 비활성화한다. 비활성 사용자는 목록에 남고 역할 토글이 잠긴다.
test("Manager가 계정을 추가하고 비활성화하며, 자기 자신·마지막 Manager 보호는 서버 문구로 보인다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  const add = await openAddUser(page);

  await add.getByLabel("로그인 아이디").fill("e2e-added");
  await add.getByLabel("닉네임").fill("추가된사용자");
  await add.getByRole("button", { name: "추가", exact: true }).click();
  await expect(add.getByLabel("재설정 링크")).toHaveValue(/reset-password\?uid=/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("table", { name: "사용자" }).getByRole("row", { name: /추가된사용자/ })).toContainText("작성자"); // 역할 배지
  const card = await openUser(page, "추가된사용자");
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "추가된사용자 작성자" })).toHaveAttribute("aria-pressed", "true"); // 새 계정은 Author

  await card.getByRole("button", { name: "추가된사용자 비활성화" }).click();
  await page.getByRole("dialog", { name: /추가된사용자\(e2e-added\) 계정을 비활성화할까요/ }).getByLabel("비활성화 사유").fill("퇴사");
  await page.getByRole("dialog", { name: /계정을 비활성화할까요/ }).getByRole("button", { name: "비활성화" }).click();
  await expect(page.getByRole("status").filter({ hasText: "비활성화했어요." })).toBeVisible();
  await expect(card).toContainText("비활성");
  await expect(card.getByRole("button", { name: "추가된사용자 작성자" })).toBeDisabled();

  await page.keyboard.press("Escape");
  const self = await openUser(page, E2E_USER.display);
  await self.getByRole("button", { name: `${E2E_USER.display} 비활성화` }).click();
  await page.getByRole("dialog", { name: /계정을 비활성화할까요/ }).getByLabel("비활성화 사유").fill("자기 비활성");
  await page.getByRole("dialog", { name: /계정을 비활성화할까요/ }).getByRole("button", { name: "비활성화" }).click();
  await expect(page.getByRole("alert")).toContainText("본인");
});

// T32 / AT-124: 이니셜은 계정 추가 때 또는 사용자 칸에서 넣는다. 잘못된 값은 서버 문구가 그 칸에 보인다.
test("Manager가 계정 추가에 이니셜을 넣고 사용자 칸에서 고치며 잘못된 값은 서버 문구로 막힌다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  const add = await openAddUser(page);

  await add.getByLabel("로그인 아이디").fill("e2e-initials");
  await add.getByLabel("닉네임").fill("이니셜사용자");
  await add.getByLabel("이니셜", { exact: true }).fill("zq");
  await expect(add.getByLabel("이니셜", { exact: true })).toHaveValue("ZQ"); // 입력을 대문자로 보인다
  await add.getByRole("button", { name: "추가", exact: true }).click();
  await expect(add.getByLabel("재설정 링크")).toBeVisible();
  await page.keyboard.press("Escape");
  const card = await openUser(page, "이니셜사용자");

  await expect(card.getByRole("textbox", { name: "이니셜사용자 이니셜", exact: true })).toHaveValue("ZQ");
  await card.getByLabel("이니셜사용자 변경 사유").fill("이니셜 정정");
  await card.getByRole("textbox", { name: "이니셜사용자 이니셜", exact: true }).fill("Q");
  await card.getByRole("button", { name: "이니셜사용자 저장" }).click();
  await expect(card.getByRole("alert")).toContainText("영문 대문자 2~5자로 입력하세요.");
  await card.getByRole("textbox", { name: "이니셜사용자 이니셜", exact: true }).fill("zr");
  await card.getByRole("button", { name: "이니셜사용자 저장" }).click();
  await expect(card.getByRole("alert")).toHaveCount(0);
  await expect(card.getByRole("textbox", { name: "이니셜사용자 이니셜", exact: true })).toHaveValue("ZR");
  await expect(card.getByText("ZR", { exact: true })).toHaveCount(0); // 확정 이니셜을 입력칸 밖에 다시 보여 주지 않는다(A-131)
});

// A-131(T45-a): 이니셜 설명은 라벨 옆 물음표 툴팁에만 있고, 입력칸 줄의 아래 선이 맞는다.
test("이니셜 설명은 물음표 툴팁에만 있고 한 줄 입력칸의 아래 선이 맞으며 역할 입력이 같은 줄이다", async ({ page }) => {
  await loginAs(page, E2E_USER);
  await openScreen(page, "사용자·권한");
  // 계정 추가 창과 편집 창은 한 번에 하나만 열린다(A-210): 계정 추가 창부터 본다
  const add = await openAddUser(page);
  const help = /영문 2~5자/;

  const addHelp = add.locator(".label-row").getByRole("button", { name: "설명" }); // 계정 추가 제목 옆 설명 버튼과 구별한다

  await expect(addHelp).toBeVisible();
  await expect(add.getByText(help)).toBeHidden();

  // AT-232(A-177): 계정 추가 제목 옆 ? 툴팁이 계정 만드는 방법을 알려 준다
  const title = add.locator("h2").getByRole("button", { name: "설명" });

  await expect(title).toHaveAttribute("data-kind", "help");
  await title.focus();
  await expect(add.getByRole("tooltip", { name: /관리자가 계정을 만들고/ })).toHaveText("관리자가 계정을 만들고 암호 설정 링크를 전해요. 받은 사람이 링크에서 암호를 정해요.");
  await expect(page.getByText("초기 암호 설정 링크예요")).toHaveCount(0);

  await addHelp.focus();
  await expect(add.getByRole("tooltip", { name: /영문 2~5자/ })).toContainText("영문 2~5자");

  // 같은 줄(세로로 겹치는 칸)끼리 아래 선이 맞는다
  const misalignedAdd = await add.locator("form").evaluate((f) => {
    const boxes = [...f.children].map((c) => ({ box: c.getBoundingClientRect(), bottom: (c.matches("button") ? c : c.querySelector("input"))!.getBoundingClientRect().bottom }));

    return boxes.flatMap((a, i) => boxes.slice(i + 1).flatMap((b) => (a.box.top < b.box.bottom && b.box.top < a.box.bottom && Math.abs(a.bottom - b.bottom) > 1 ? [`${a.bottom} ≠ ${b.bottom}`] : [])));
  });

  expect(misalignedAdd).toEqual([]);
  await add.getByRole("button", { name: "추가", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(add).toHaveCount(0);

  // 편집 창
  const card = await openUser(page, E2E_USER.display);

  await expect(card.getByRole("button", { name: "설명" })).toBeVisible();
  await expect(card.getByText(help)).toBeHidden();
  await card.getByRole("button", { name: "설명" }).focus();
  await expect(card.getByRole("tooltip")).toContainText("이미 만든 보고서 번호는 그대로");

  await expect(card).not.toContainText("이니셜 없음");


  const centers = await card.locator("input[type=checkbox], [role=group] > button").evaluateAll((l) => l.map((e) => (e.getBoundingClientRect().top + e.getBoundingClientRect().bottom) / 2));

  expect(centers).toHaveLength(3);
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(2);
  expect(await card.evaluate((e) => getComputedStyle(e).borderLeftWidth)).toBe("0px");
});
