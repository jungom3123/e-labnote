import { expect, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, decideVia, loginAs, openScreen, setRoles, submitVia, openShare } from "./helpers";

test("개정본·서명·변경 비교·의견 이력과 감사 조회", async ({ browser }) => {
  const writer = await (await browser.newContext()).newPage();
  await loginAs(writer, E2E_USER);
  const member = await (await browser.newContext()).newPage();
  await loginAs(member, E2E_MEMBER);

  // 준비: v1 제출 → 반려 → v2 제출 → 승인 (API)
  const users = (await apiCall(writer, "GET", "/users")).json.data;
  const m = users.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
  await setRoles(writer, E2E_MEMBER.login, { approver: true });
  const created = (await apiCall(writer, "POST", "/notes", { work_date: "2026-07-01" })).json.data;
  const noteId = created.note_id;

  let saved = (await apiCall(writer, "PATCH", `/notes/${noteId}/draft`, {
    __ifMatch: created.etag, title: "점도 측정", result_summary: "1200 cP",
    no_experiments: true,
  })).json.data;

  await submitVia(writer, noteId, saved.draft_version, m.id);
  await decideVia(member, created.draft.display_number, "RETURN");
  const resumed = (await apiCall(writer, "POST", `/notes/${noteId}/resume-returned`, {})).json.data;
  saved = (await apiCall(writer, "PATCH", `/notes/${noteId}/draft`, { __ifMatch: resumed.etag, result_summary: "1250 cP" })).json.data;
  await submitVia(writer, noteId, saved.draft_version, m.id);
  await decideVia(member, created.draft.display_number, "APPROVE");

  // 작성자: 이력 화면
  await writer.goto(`/#/notes/${noteId}`);
  // AT-271: h1 아래 정보는 이름을 붙인다(번호가 맨 앞, A-206·T56)
  await expect(writer.locator(".facts")).toHaveText(new RegExp(`^번호${created.draft.display_number}업무일[\\d-]+작성한 사람시험연구원$`));
  const current = writer.getByRole("region", { name: "선택한 개정본" });
  // AT-269: 개정본은 따로 구역 없이 선택한 개정본 맨 위의 드롭박스(버전 h2 자리, T56). 날짜 앞에 `제출` 없음
  const list = current.getByRole("combobox", { name: "개정본" });
  await expect(list.locator("option")).toHaveText([/^v1 · 반려 · /, /^v2 · 승인 · /]);
  await expect(list).not.toContainText("제출");
  await expect(list).toBeEnabled();
  await expect(writer.getByRole("heading", { level: 2, name: "개정본" })).toHaveCount(0);
  await expect(current.getByRole("heading", { level: 2 })).toHaveCount(0);
  await expect(current).toContainText("1250 cP");
  // A-206: h1은 보고서 이름. 복사 4개는 머리의 공유 메뉴 안(공유 구역은 없다)
  await expect(writer.getByRole("heading", { level: 1 })).toHaveText("점도 측정_V2");
  await expect(writer.getByRole("region", { name: "공유" })).toHaveCount(0);
  await openShare(writer);
  const menu = writer.locator(".page-head .share-menu");

  for (const name of ["이 버전 링크 복사", "현재 보고서 링크 복사", "텍스트 복사", "이미지 복사"]) {
    await expect(menu.getByRole("button", { name })).toHaveCount(1);
    await expect(current.getByRole("button", { name })).toHaveCount(0);
  }

  await writer.keyboard.press("Escape");
  await expect(writer.getByRole("button", { name: "내려받기" })).toBeVisible();
  // AT-270: 머리의 내려받기 아이콘도 옆 버튼처럼 테두리가 있고 높이가 같다(T56)
  const share = writer.getByRole("button", { name: "공유", exact: true });
  const down = writer.getByRole("button", { name: "내려받기" });

  expect(await down.evaluate((e) => getComputedStyle(e).borderTopColor)).toBe(await share.evaluate((e) => getComputedStyle(e).borderTopColor));
  expect((await down.boundingBox())!.height).toBe((await share.boundingBox())!.height);
  // AT-270: 새 보고서 만들기 창의 버튼 글자가 잘리지 않는다
  await writer.getByRole("button", { name: "새 보고서 만들기" }).click();
  const copy = writer.getByRole("dialog", { name: "새 보고서 만들기" });

  for (const b of await copy.getByRole("button").all()) expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await copy.getByRole("button", { name: "취소" }).click();
  await expect(writer.getByRole("button", { name: "내보내기" })).toHaveCount(0);
  await list.selectOption({ index: 0 });
  await expect(writer.getByRole("heading", { level: 1 })).toHaveText("점도 측정");
  await list.selectOption({ index: 1 });
  await expect(current).toContainText("1250 cP");
  // 개정본 고르기는 저장할 입력이 아니다: 탭 새로 고침이 묻지 않는다
  const asked: string[] = [];
  const onDialog = (d: { message: () => string; dismiss: () => Promise<void> }) => { asked.push(d.message()); void d.dismiss(); };

  writer.on("dialog", onDialog);
  await writer.getByRole("button", { name: /새로 고침$/ }).filter({ visible: true }).last().click();
  await expect(writer.getByRole("status").filter({ hasText: "탭을 새로 고쳤어요." })).toBeVisible();
  writer.off("dialog", onDialog);
  expect(asked).toEqual([]);
  await expect(list).toHaveValue(await list.locator("option").nth(1).getAttribute("value") ?? "");
  // T36(A-101): 새 개정본은 서명 대신 검토 결정(승인자·시각)을 보인다
  await expect(current.getByRole("list", { name: "검토 결정" })).toContainText("승인 · 시험구성원");
  await expect(current).not.toContainText("내부 확인 서명");
  await writer.getByLabel("비교 기준").selectOption({ label: "v1" });
  await writer.getByLabel("비교 대상").selectOption({ label: "v2" });
  await writer.getByRole("button", { name: "비교", exact: true }).click();
  const diff = writer.getByRole("region", { name: "변경 비교" });
  await expect(diff).toContainText("결과 요약");
  await expect(diff).toContainText("1200 cP");
  await expect(diff).toContainText("1250 cP");

  // AT-161: 의견 스레드 — 작성자가 의견 둘(전체·v1)을 남기고, 검토자가 UI로 셋째를 남긴다
  const v1 = (await apiCall(writer, "GET", `/notes/${noteId}/revisions`)).json.data[0].id;
  await apiCall(writer, "POST", `/notes/${noteId}/comments`, { text: "첫 번째 의견", target_revision_id: null });
  await apiCall(writer, "POST", `/notes/${noteId}/comments`, { text: "둘째 의견", target_revision_id: v1 });

  await member.goto(`/#/notes/${noteId}`);
  const comments = member.getByRole("region", { name: "의견" });
  const thread = comments.getByRole("list", { name: "의견 목록" });
  await expect(thread.getByRole("listitem")).toHaveCount(2);
  await comments.getByLabel("대상 버전").selectOption({ label: "v1" });
  await comments.getByLabel("새 의견").fill("재측정 계획을 남겨 주세요.");
  await comments.getByRole("button", { name: "의견 남기기" }).click();
  await expect(thread.getByRole("listitem")).toHaveCount(3);
  await expect(comments.getByLabel("새 의견")).toHaveValue("");

  const items = thread.getByRole("listitem");
  await expect(items.nth(0)).toContainText("첫 번째 의견");
  await expect(items.nth(1)).toContainText("둘째 의견");
  await expect(items.nth(1)).toContainText("v1");
  await expect(items.nth(2)).toContainText("재측정 계획을 남겨 주세요.");
  await expect(items.nth(0)).toContainText("시험연구원");
  await expect(items.nth(2)).toContainText("시험구성원");
  await expect(items.nth(0).locator(".avatar")).toHaveAttribute("aria-hidden", "true");
  await expect(items.nth(0).locator(".avatar")).toHaveText("시"); // 사이드바처럼 첫 글자(T56)
  await expect(items.nth(2).locator("time")).toHaveText("방금");
  await expect(items.nth(2).locator("time")).toHaveAttribute("title", /\d{4}-\d{2}-\d{2}/);

  // 남의 의견에는 수정·철회가 없다
  await expect(items.nth(0).getByRole("button", { name: "수정", exact: true })).toHaveCount(0);
  await expect(items.nth(0).getByRole("button", { name: "철회" })).toHaveCount(0);
  await expect(items.nth(0).getByRole("button", { name: "이력" })).toBeVisible();

  const mine = items.nth(2);
  await mine.getByRole("button", { name: "수정", exact: true }).click();
  await mine.getByLabel("의견 수정").fill("재측정 일정을 남겨 주세요.");
  await mine.getByRole("button", { name: "수정 저장" }).click();
  await expect(mine).toContainText("재측정 일정을 남겨 주세요.");
  await expect(mine).toContainText("수정됨");
  await mine.getByRole("button", { name: "이력" }).click();
  await expect(mine).toContainText("1: 재측정 계획을 남겨 주세요.");
  await expect(mine).toContainText("2: 재측정 일정을 남겨 주세요.");
  await mine.getByRole("button", { name: "철회" }).click();
  await expect(mine).toContainText("철회된 의견");
  await expect(mine.getByRole("button", { name: "수정", exact: true })).toHaveCount(0);
  await expect(mine.getByRole("button", { name: "철회" })).toHaveCount(0);
  await expect(mine.getByRole("button", { name: "이력" })).toBeVisible();

  // 관리자: 감사 조회
  await openScreen(writer, "변경 이력");
  // 동작은 한국어 이름, 코드는 칸의 title에 남고, 대상은 보고서 번호로 보인다(A-185)
  const audit = writer.getByRole("table", { name: "감사 이벤트" });

  await expect(audit.locator('td[title="note.submitted"]').first()).toHaveText("제출");
  await expect(audit.locator('td[title="review.returned"]').first()).toHaveText("반려");
  await expect(audit.getByRole("cell", { name: /^보고서 [A-Z]+-\d{6}-\d+$/ }).first()).toBeVisible();
});
