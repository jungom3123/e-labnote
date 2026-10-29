import { expect, Page } from "@playwright/test";
import type { JsonBody } from "../../src/api/client";

export async function loginAs(page: Page, user: { login: string; password: string }) {
  await page.goto("/");
  await page.getByLabel("로그인명").fill(user.login);
  await page.getByLabel("암호").fill(user.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await page.getByRole("button", { name: "로그아웃" }).waitFor();
}

/** 화면 밖 준비 작업: 같은 세션·CSRF로 API를 호출한다. */
export async function apiCall(page: Page, method: string, path: string, body?: JsonBody) {
  // 브라우저로 넘기기 전에 직렬화한다. __ifMatch는 본문이 아니라 If-Match 헤더로 보낸다.
  const ifMatch = body?.__ifMatch ? String(body.__ifMatch) : null;
  const payload = body ? JSON.stringify(body, (k, v) => (k === "__ifMatch" ? undefined : v)) : null;

  return page.evaluate(
    async ({ method, path, ifMatch, payload }) => {
      await fetch("/api/v1/auth/csrf");
      const csrf = document.cookie.split("; ").find((c) => c.startsWith("csrftoken="))!.split("=")[1];
      const headers = new Headers({ "Content-Type": "application/json", "X-CSRFToken": csrf, "Idempotency-Key": crypto.randomUUID() });

      if (ifMatch) headers.set("If-Match", ifMatch);

      const res = await fetch(`/api/v1${path}`, { method, headers, body: payload });

      return { status: res.status, json: await res.json().catch(() => null) };
    },
    { method, path, ifMatch, payload },
  );
}

export async function submitVia(page: Page, noteId: string, version: number, reviewerId: string, password: string) {
  const auth = (await apiCall(page, "POST", "/auth/reauthenticate", { password })).json.data.auth_event_id;

  const res = await apiCall(page, "POST", `/notes/${noteId}/submissions`, {
    expected_draft_version: version, reviewer_id: reviewerId, auth_event_id: auth, statement_version: "submit-v1",
  });

  expect(res.status).toBe(201);
}

export async function decideVia(page: Page, prefix: string, decision: "APPROVE" | "RETURN", password: string) {
  const inbox = (await apiCall(page, "GET", "/reviews")).json.data;
  const item = inbox.find((i: { display_number: string }) => i.display_number.startsWith(prefix));
  const auth = decision === "APPROVE" ? (await apiCall(page, "POST", "/auth/reauthenticate", { password })).json.data.auth_event_id : null;

  const res = await apiCall(page, "POST", `/reviews/${item.id}/decisions`, {
    expected_review_version: item.row_version, target_revision_id: item.revision_id, decision, reason: decision === "RETURN" ? "근거 보완" : "", auth_event_id: auth,
  });

  expect(res.status).toBe(200);
}

/** 화면 이동: 2단계면 "모든 화면" 팝오버를 열고, 홈이면 홈 그리드에서 바로 링크를 누른다. */
export async function openScreen(page: Page, label: string | RegExp) {
  const button = page.getByRole("button", { name: "모든 화면" });
  const grid = page.getByRole("navigation", { name: "모든 화면" });

  await button.or(grid).first().waitFor();

  if (await button.isVisible()) await button.click();

  // 방금 받은 권한(프로젝트 생성 등)으로 아직 흐린 타일일 수 있다. 앱이 누를 때 권한을 다시 읽어 열므로
  // 흐린 타일만 force로 누른다(aria-disabled는 Playwright가 사용 불가로 보아 기다림, A-46)
  const link = grid.getByRole("link", { name: label });

  await link.click({ force: (await link.getAttribute("aria-disabled")) === "true" });
}

type AccessDoc = {
  authz_epoch: number;
  system: { roles: string[]; custom: JsonBody[] };
  projects: { project_id: string; roles: string[]; custom: JsonBody[] }[];
  collections: { collection_id: string; custom: JsonBody[] }[];
};

/** 한 프로젝트의 역할을 설정하고 개별 권한을 더한다. PUT은 전체 교체라 읽은 system·다른 프로젝트·컬렉션과, 그 프로젝트에 이미 있던 개별 권한(생성자의 관리 권한 등)은 그대로 되돌려 보낸다. */
export async function setProjectAccess(
  page: Page, userId: string, projectId: string, roles: string[],
  custom: { action: string; ownership?: "ANY" | "SELF"; effect?: "ALLOW" | "DENY" }[] = [],
) {
  const a: AccessDoc = (await apiCall(page, "GET", `/users/${userId}/access`)).json.data;
  const kept = a.projects.find((p) => p.project_id === projectId)?.custom ?? [];
  const entry = { project_id: projectId, roles, custom: [...kept, ...custom.map((c) => ({ ownership: "ANY", effect: "ALLOW", ...c }))] };
  const projects = [...a.projects.filter((p) => p.project_id !== projectId).map(({ project_id, roles, custom }) => ({ project_id, roles, custom })), entry];

  const res = await apiCall(page, "PUT", `/users/${userId}/access`, {
    system: a.system, projects,
    collections: a.collections.map(({ collection_id, custom }) => ({ collection_id, custom })),
    expected_authz_epoch: a.authz_epoch, reason: "e2e 권한 설정",
  });

  expect(res.status).toBe(200);
}

/** 생성자는 관리 권한만 받으므로(A-47) 노트를 쓰는 시험은 자신에게 Author를 명시적으로 준다. */
export async function grantAuthorToSelf(page: Page, projectId: string) {
  const me = (await apiCall(page, "GET", "/me")).json.data;

  await setProjectAccess(page, me.id, projectId, ["AUTHOR"]);
}

/** 화면에서 만든 프로젝트(코드로 찾음)에 자신을 Author로 지정한다. */
export async function grantAuthorByCode(page: Page, code: string) {
  const project = (await apiCall(page, "GET", "/projects")).json.data.find((p: { code: string }) => p.code === code);

  await grantAuthorToSelf(page, project.id);
}

/** API로 프로젝트를 만들고 자신을 Author로 지정한다. */
export async function createProject(page: Page, body: JsonBody) {
  const created = await apiCall(page, "POST", "/projects", body);

  await grantAuthorToSelf(page, created.json.data.id);

  return created;
}
