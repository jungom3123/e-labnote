// 비교판 확인: 격자·상세 창·밀어서 비교·DESIGN.md 탭·고르기·프롬프트·휴대폰 폭을 실제로 눌러 보고 사진을 남긴다.
// 실행: node redesign-board/capture/qa.mjs  (serve.mjs가 4600에 떠 있어야 한다)
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, repo } from "./lib.mjs";

const { CARDS } = await import(pathToFileURL(resolve(repo, "redesign-board/site/data/cards.js")).href);
const withDesign = CARDS.filter((c) => c.design).length;

const out = resolve(repo, "redesign-board/capture/qa");
mkdirSync(out, { recursive: true });
const URL = "http://localhost:4600/";
const errors = [];
const check = (ok, what) => { console.log(ok ? "PASS" : "FAIL", what); if (!ok) errors.push(what); };

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR" });
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://localhost:4600" });
const p = await ctx.newPage();
p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
p.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });

await p.goto(URL);
await p.waitForLoadState("networkidle");
await p.waitForTimeout(800);
check((await p.locator(".card").count()) === CARDS.length, `카드 ${CARDS.length}장이 보인다`);
await p.screenshot({ path: resolve(out, "1-grid.png") });

await p.locator('.card[data-id="R01"] .card-open').hover();
await p.waitForTimeout(900);
await p.screenshot({ path: resolve(out, "2-hover.png") });

await p.locator('.card[data-id="R01"] .pick').click();
await p.locator('.card[data-id="C05"] .pick').click();
await p.locator('.card[data-id="X01"] .pick').click();
check((await p.locator("#trayCount").innerText()) === "3", "3장 고르면 아래 띠에 3");

await p.locator('.card[data-id="C05"] .card-open').click();
await p.waitForTimeout(1400);
check(await p.locator("#detail").evaluate((d) => d.open), "카드를 누르면 상세 창이 열린다");
const st = p.locator("#dStage");
const box = await st.boundingBox();
await p.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
await p.mouse.down();
await p.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 6 });
await p.mouse.up();
const split = await st.evaluate((e) => e.style.getPropertyValue("--split"));
check(parseFloat(split) < 30, `손잡이를 밀면 경계가 움직인다(${split})`);
await p.screenshot({ path: resolve(out, "3-detail-slide.png") });

await p.locator('#dTabs [data-tab="design"]').click();
check((await p.locator(".mddiff .add").count()) > 0, "DESIGN.md 탭에 바뀔 문장(+)이 보인다");
await p.screenshot({ path: resolve(out, "4-detail-design.png") });

await p.locator('#dModes [data-mode="side"]').click();
await p.locator('#dTabs [data-tab="prompt"]').click();
check((await p.locator("#dPanel pre").innerText()).includes("[C05]"), "프롬프트 탭에 카드 프롬프트가 있다");
await p.screenshot({ path: resolve(out, "5-detail-side-prompt.png") });

const before = await p.locator("#dId").innerText();
await p.keyboard.press("ArrowRight");
check((await p.locator("#dId").innerText()) !== before, "→ 키로 다음 카드");
const info = await p.locator("#dInfo").boundingBox();
const id2 = await p.locator("#dId").innerText();
await p.mouse.move(info.x + info.width * 0.8, info.y + 300);
await p.mouse.down();
await p.mouse.move(info.x + info.width * 0.2, info.y + 305, { steps: 8 });
await p.mouse.up();
check((await p.locator("#dId").innerText()) !== id2, "정보 칸을 좌우로 밀면 다음 카드");

await p.locator("#dClose").click();
await p.locator('.card[data-id="X01"] .card-open').click();
await p.waitForTimeout(500);
check((await p.locator("#dStage .replay").count()) === 1, "움직임 카드는 살아 있는 시연 + 다시 재생");
await p.screenshot({ path: resolve(out, "6-motion.png") });
await p.locator("#dClose").click();

await p.locator("#trayPrompt").click();
const text = await p.locator("#pText").innerText();
check(text.startsWith("케미존 ELN 리디자인") && text.indexOf("[C05]") < text.indexOf("[R01]") && text.includes("DESIGN.md"), "전체 프롬프트: 고른 3개, 공통 틀이 보고서보다 먼저, DESIGN.md 지시 포함");
await p.locator("#pCopy").click();
check((await p.evaluate(() => navigator.clipboard.readText())).startsWith("케미존 ELN 리디자인"), "프롬프트 복사가 클립보드에 들어간다");
await p.screenshot({ path: resolve(out, "7-prompt.png") });
await p.locator("#pClose").click();

await p.reload();
await p.waitForLoadState("networkidle");
check((await p.locator("#countPicked").innerText()) === "3", "새로 고침해도 고른 것이 남는다");
await p.locator('.side-link[data-view="design"]').click();
check((await p.locator(".card").count()) === withDesign, `DESIGN.md 바뀜 보기: ${withDesign}장`);
await p.fill("#search", "Linear");
const nLinear = await p.locator(".card").count();
check(nLinear > 0, `검색 ‘Linear’: ${nLinear}장`);

const m = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "ko-KR" });
const mp = await m.newPage();
await mp.goto(URL);
await mp.waitForLoadState("networkidle");
await mp.waitForTimeout(600);
check(await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "휴대폰 폭에서 가로로 넘치지 않는다");
await mp.screenshot({ path: resolve(out, "8-mobile.png") });
await mp.locator('.card[data-id="H01"] .card-open').click();
await mp.waitForTimeout(800);
await mp.screenshot({ path: resolve(out, "9-mobile-detail.png") });

await b.close();
console.log(errors.length ? "문제: " + errors.join(" | ") : "모두 통과");
