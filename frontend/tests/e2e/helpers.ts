import { Page } from "@playwright/test";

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
