// 2단계: 카드마다 실제 화면의 AS-IS를 찍고, 같은 화면에 시안 CSS·JS를 덧씌워 TO-BE를 찍는다.
// 실행: node redesign-board/capture/shots.mjs [카드ID ...]   (survey.mjs로 합성 데이터를 먼저 넣어 둔다)
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BASE, chromium, login, MEMBER, open, repo, settle } from "./lib.mjs";

const { CARDS } = await import(pathToFileURL(resolve(repo, "redesign-board/site/data/cards.js")).href);
const seed = JSON.parse(readFileSync(resolve(repo, "redesign-board/capture/survey/seed.json"), "utf8"));
const out = resolve(repo, "redesign-board/site/shots");
mkdirSync(out, { recursive: true });

const only = process.argv.slice(2);
const cards = CARDS.filter((c) => c.capture && (!only.length || only.includes(c.id)));
const fill = (h) => h.replace("NOTE1", seed.notes[1]).replace("NOTE0", seed.notes[0]).replace("EXP1", seed.e1);

// 시안 스크립트가 쓰는 작은 도우미
const HELPERS = `window.R={q:(s)=>document.querySelector(s),qa:(s)=>[...document.querySelectorAll(s)],
h:(html)=>{const t=document.createElement('template');t.innerHTML=html.trim();return t.content.firstElementChild;},
byText:(s,txt)=>[...document.querySelectorAll(s)].find((e)=>e.textContent.includes(txt))};`;

const browser = await chromium.launch();
const contexts = {};

// 작은 범위는 상세 창에서 크게 보므로 2배로 찍는다
const scaleOf = (cap) => (cap.clip && cap.clip.w * cap.clip.h < 400000) || cap.sel ? 2 : 1;

async function contextFor(kind = "user", scale = 1) {
  const key = `${kind}@${scale}`;
  if (contexts[key]) return contexts[key];

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", deviceScaleFactor: scale });
  if (kind !== "login") await login(await ctx.newPage(), kind === "member" ? MEMBER : undefined);

  return (contexts[key] = ctx);
}

async function region(page, cap) {
  if (cap.clip) return { x: cap.clip.x, y: cap.clip.y, width: cap.clip.w, height: cap.clip.h };

  const box = await page.locator(cap.sel).first().boundingBox();
  const pad = cap.pad ?? 0;

  return { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + pad * 2, height: Math.min(box.height + pad * 2, cap.maxH ?? 2000) };
}

async function shoot(page, cap, path) {
  const r = await region(page, cap);
  const full = r.y + r.height > 900;
  await page.screenshot({ path, clip: r, fullPage: full });
}

const failed = [];

for (const card of cards) {
  const cap = card.capture;

  try {
    const ctx = await contextFor(cap.ctx, scaleOf(cap));
    let page;

    if (cap.ctx === "login") {
      page = await ctx.newPage();
      await page.goto(BASE + "/");
      await settle(page);
    } else {
      page = await open(ctx, fill(cap.route));

      for (const h of cap.visit ?? []) {
        await page.evaluate((x) => { location.hash = x; }, fill(h));
        await settle(page);
      }
    }

    await page.mouse.move(1, 899);
    await page.addScriptTag({ content: HELPERS });

    if (cap.prep) {
      await page.evaluate(cap.prep);
      await page.waitForTimeout(cap.wait ?? 300);
    }

    await shoot(page, cap, resolve(out, `${card.id}-asis.png`));

    if (cap.css) await page.addStyleTag({ content: cap.css });
    if (cap.js) await page.evaluate(cap.js);
    await page.waitForTimeout(cap.prep ? 300 : cap.wait ?? 300);
    await shoot(page, cap, resolve(out, `${card.id}-tobe.png`));
    await page.close();
    console.log("ok", card.id);
  } catch (e) {
    failed.push(card.id);
    console.log("FAIL", card.id, String(e).split("\n")[0]);
  }
}

await browser.close();
console.log(failed.length ? `실패: ${failed.join(", ")}` : `모두 ${cards.length}장 완료`);
