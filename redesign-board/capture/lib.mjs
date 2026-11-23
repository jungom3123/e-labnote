// 비교판 캡처 공용 도우미. frontend에 설치된 Playwright를 그대로 쓴다(새 의존성 없음).
// 시험용 합성 계정·합성 데이터만 쓴다(실제 연구 데이터 금지).
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const repo = resolve(here, "../..");
const require = createRequire(resolve(repo, "frontend/package.json"));
export const { chromium } = require("playwright");

export const BASE = "http://localhost:5173";
export const USER = { login: "e2e-researcher", password: "synthetic-E2E-pass-2026" };
export const MEMBER = { login: "e2e-member", password: "synthetic-E2E-member-2026" };

export async function login(page, user = USER) {
  await page.goto(BASE + "/");
  await page.getByLabel("로그인명").fill(user.login);
  await page.getByLabel("암호").fill(user.password);
  await page.getByRole("button", { name: "로그인" }).click();
  await page.getByRole("button", { name: "로그아웃" }).waitFor();
}

export async function api(page, method, path, body) {
  const ifMatch = body?.__ifMatch ? String(body.__ifMatch) : null;
  const payload = body ? JSON.stringify(body, (k, v) => (k === "__ifMatch" ? undefined : v)) : null;

  return page.evaluate(async ({ method, path, ifMatch, payload }) => {
    await fetch("/api/v1/auth/csrf");
    const csrf = document.cookie.split("; ").find((c) => c.startsWith("csrftoken=")).split("=")[1];
    const headers = new Headers({ "Content-Type": "application/json", "X-CSRFToken": csrf, "Idempotency-Key": crypto.randomUUID() });

    if (ifMatch) headers.set("If-Match", ifMatch);

    const res = await fetch(`/api/v1${path}`, { method, headers, body: payload });

    return { status: res.status, json: await res.json().catch(() => null) };
  }, { method, path, ifMatch, payload });
}

/**
 * 그 화면 하나만 새 페이지로 연다. 작업 공간 탭은 sessionStorage(페이지마다 따로)에 있어
 * 새 페이지면 탭이 쌓이지 않는다. 로그인 쿠키는 같은 컨텍스트라 그대로다.
 */
export async function open(ctx, hash) {
  const page = await ctx.newPage();
  await page.goto(BASE + "/" + hash);
  await page.getByRole("button", { name: "로그아웃" }).waitFor();
  await settle(page);
  await page.waitForTimeout(700);

  return page;
}

/** 화면이 그려지고 글꼴·이미지가 다 올 때까지 기다린다. */
export async function settle(page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
}
