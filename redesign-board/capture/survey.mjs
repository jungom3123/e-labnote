// 1단계: 합성 데이터를 넣고(한 번만) 모든 화면을 통째로 찍는다. 카드 영역을 정하는 데 쓴다.
// 실행: node redesign-board/capture/survey.mjs  (백엔드 8000, vite 5173이 떠 있어야 한다)
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { api, chromium, login, MEMBER, open, repo, settle, BASE } from "./lib.mjs";

const out = resolve(repo, "redesign-board/capture/survey");
mkdirSync(out, { recursive: true });
const seedFile = resolve(out, "seed.json");

async function setRoles(page, loginName, patch) {
  const u = (await api(page, "GET", "/roles")).json.data.users.find((x) => x.login_name === loginName);
  const approver = patch.approver ?? (patch.author === undefined ? u.approver : !patch.author);

  return api(page, "PUT", `/users/${u.id}/roles`, { manager: patch.manager ?? u.manager, approver, author: !approver, expected_authz_epoch: u.authz_epoch, reason: "비교판 준비" });
}

const rv = async (page, id) => (await api(page, "GET", `/experiments/${id}`)).json.data.row_version;

async function experiment(page, pid, code, title, purpose, values, submit = true) {
  const exp = (await api(page, "POST", "/experiments", { project_id: pid, work_date: "2026-11-18", title })).json.data;
  await api(page, "PATCH", `/experiments/${exp.id}`, { expected_row_version: await rv(page, exp.id), purpose });

  if (values) {
    const t = (await api(page, "POST", `/projects/${pid}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
    const col = (await api(page, "POST", `/formulation-tables/${t}/columns`, { name: "아크릴 수지", kind: "NUMBER" })).json.data.id;
    const col2 = (await api(page, "POST", `/formulation-tables/${t}/columns`, { name: "경화제", kind: "NUMBER" })).json.data.id;
    await api(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" });

    for (const [i, v] of values.entries()) await api(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: String(60 + i * 5), [col2]: String(8 + i) }, remark: i ? "" : "기준 배합" });

    const slot = (await api(page, "GET", `/experiments/${exp.id}`)).json.data.slots[0].id;
    await api(page, "POST", `/experiments/${exp.id}/formulation-links`, { expected_row_version: await rv(page, exp.id), slot_id: slot, text: `${code}-U-001~00${values.length}` });
    const item = (await api(page, "POST", "/measurement-items", { name: `점도 ${code}`, unit: "cP", kind: "NUMBER", grade_options: [] })).json.data.id;
    await api(page, "PUT", `/experiments/${exp.id}/result-columns`, { expected_row_version: await rv(page, exp.id), template_version_id: null, extra_item_ids: [item] });
    const runs = (await api(page, "GET", `/experiments/${exp.id}`)).json.data.runs;
    await api(page, "POST", `/experiments/${exp.id}/results`, { expected_row_version: await rv(page, exp.id), cells: runs.map((r, i) => ({ run_id: r.id, item_id: item, value: String(values[i]) })) });
  }

  if (submit) await api(page, "POST", `/experiments/${exp.id}/submit`, { expected_row_version: await rv(page, exp.id) });

  return exp.id;
}

async function seed(page) {
  if (existsSync(seedFile)) return JSON.parse(readFileSync(seedFile, "utf8"));

  await setRoles(page, MEMBER.login, { approver: true });
  const p1 = (await api(page, "POST", "/projects", { code: "COAT", name: "코팅 접착력 개선" })).json.data.id;
  const p2 = (await api(page, "POST", "/projects", { code: "UVINK", name: "UV 잉크 경화 속도" })).json.data.id;
  const e1 = await experiment(page, p1, "COAT", "상도 점도 비교", "경화제 비율에 따른 점도 변화 확인", [1240, 1315, 1402]);
  const e2 = await experiment(page, p2, "UVINK", "광개시제 함량 시험", "광개시제 2~4% 경화 시간 비교", null);
  const e3 = await experiment(page, p1, "COAT", "하도 부착 시험(작성 중)", "하도 부착력 확인", null, false);

  const notes = [];

  for (const [title, summary] of [["상도 점도 정리", "경화제 10%에서 점도가 가장 안정적"], ["UV 경화 1차 결과", "광개시제 3%가 기준"], ["주간 업무 정리", ""]]) {
    const c = (await api(page, "POST", "/notes", { work_date: "2026-11-20" })).json.data;
    await api(page, "PATCH", `/notes/${c.note_id}/draft`, { __ifMatch: c.etag, title, result_summary: summary });
    notes.push(c.note_id);
  }

  const roles = (await api(page, "GET", "/roles")).json.data.users;
  const member = roles.find((x) => x.login_name === MEMBER.login);
  const d = (await api(page, "GET", `/notes/${notes[0]}/draft`)).json.data;
  const none = (await api(page, "PATCH", `/notes/${notes[0]}/draft`, { __ifMatch: d.etag, no_experiments: true })).json.data;
  const sub = await api(page, "POST", `/notes/${notes[0]}/submissions`, { expected_draft_version: none.draft_version, reviewer_id: member.id });
  const s = { p1, p2, e1, e2, e3, notes, submit: sub.status };
  writeFileSync(seedFile, JSON.stringify(s, null, 2));

  return s;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR" });
const page = await ctx.newPage();

// 로그인 화면은 로그인 전에 찍는다
await page.goto(BASE + "/");
await settle(page);
await page.screenshot({ path: resolve(out, "login.png") });

await login(page);
const s = await seed(page);
console.log("seed", JSON.stringify(s));

const routes = {
  home: "#/", reports: "#/daily", report: `#/reports/${s.notes[1]}`, read: `#/notes/${s.notes[0]}`, search: "#/search",
  templates: "#/templates", notifications: "#/notifications", projects: "#/projects", catalog: "#/catalog",
  formulations: "#/formulations", analytics: "#/analytics", permissions: "#/permissions", audit: "#/audit",
  operations: "#/operations", experiment: `#/experiments/${s.e1}`,
};

for (const [name, hash] of Object.entries(routes)) {
  const p = await open(ctx, hash);
  await p.screenshot({ path: resolve(out, `${name}.png`), fullPage: true });
  await p.close();
  console.log("shot", name);
}

const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ko-KR", deviceScaleFactor: 2 });
await login(await phone.newPage());

for (const name of ["home", "reports", "report"]) {
  const p = await open(phone, routes[name]);
  await p.screenshot({ path: resolve(out, `m-${name}.png`) });
  await p.close();
}

const rev = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR" });
await login(await rev.newPage(), MEMBER);
await (await open(rev, "#/reviews")).screenshot({ path: resolve(out, "reviews.png"), fullPage: true });

await browser.close();
