import { expect, Page } from "@playwright/test";

export async function loginAs(page: Page, user: { login: string; password: string }) {
  await page.goto("/");
  await page.getByLabel("로그인명").fill(user.login);
  await page.getByLabel("암호").fill(user.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await page.getByRole("button", { name: "로그아웃" }).waitFor();
}

/** 화면 밖 준비 작업: 같은 세션·CSRF로 API를 호출한다. */
export async function apiCall(page: Page, method: string, path: string, body?: object) {
  return page.evaluate(
    async ({ method, path, body }) => {
      await fetch("/api/v1/auth/csrf");
      const csrf = document.cookie.split("; ").find((c) => c.startsWith("csrftoken="))!.split("=")[1];
      const headers: Record<string, string> = { "Content-Type": "application/json", "X-CSRFToken": csrf, "Idempotency-Key": crypto.randomUUID() };
      if (body && "__ifMatch" in body) headers["If-Match"] = (body as { __ifMatch: string }).__ifMatch;
      const res = await fetch(`/api/v1${path}`, { method, headers, body: body ? JSON.stringify(body, (k, v) => (k === "__ifMatch" ? undefined : v)) : undefined });
      return { status: res.status, json: await res.json().catch(() => null) };
    },
    { method, path, body },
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
