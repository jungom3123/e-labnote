import { AREAS, CARDS } from "./data/cards.js";

const AREA_COLOR = { "공통 틀": "#7257ff", 홈: "#22bdd6", 로그인: "#f2c84b", 보고서: "#ff725e", "실험·배합": "#36c08a", 관리: "#9aa3b2", 움직임: "#e66bd1", "디자인 규칙": "#5b8cff" };
const IMPACTS = ["큰", "중간", "작은"];
const KINDS = ["화면", "움직임", "디자인 규칙"];
const STORE = "rb-picked";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

const state = {
  view: "all",
  query: "",
  impact: new Set(),
  kind: new Set(),
  picked: new Set(JSON.parse(localStorage.getItem(STORE) ?? "[]").filter((id) => CARDS.some((c) => c.id === id))),
  list: [],
  index: 0,
  mode: "slide",
  tab: "change",
};

const savePicked = () => localStorage.setItem(STORE, JSON.stringify([...state.picked]));

function visible() {
  const q = state.query.trim().toLowerCase();

  return CARDS.filter((c) => {
    if (state.view === "picked" && !state.picked.has(c.id)) return false;
    if (state.view === "design" && !c.design) return false;
    if (AREAS.includes(state.view) && c.area !== state.view) return false;
    if (state.impact.size && !state.impact.has(c.impact)) return false;
    if (state.kind.size && !state.kind.has(c.kind)) return false;
    if (!q) return true;

    const hay = [c.id, c.title, c.screen, c.area, ...c.problems, ...c.changes, ...c.refs.map((r) => r.name)].join(" ").toLowerCase();

    return hay.includes(q);
  });
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2200);
}

function renderNav() {
  $("#areaNav").innerHTML = AREAS.map((a) => `
    <button class="side-link" data-view="${a}">
      <span class="dot" style="background:${AREA_COLOR[a]}"></span><span>${a}</span><b>${CARDS.filter((c) => c.area === a).length}</b>
    </button>`).join("");
  $("#countAll").textContent = CARDS.length;
  $("#countDesign").textContent = CARDS.filter((c) => c.design).length;
  updateCounts();

  document.querySelectorAll(".side-link").forEach((b) => b.addEventListener("click", () => {
    state.view = b.dataset.view;
    render();
  }));

  for (const [key, values] of [["impact", IMPACTS], ["kind", KINDS]]) {
    const box = document.querySelector(`.chips[data-filter="${key}"]`);
    box.innerHTML = values.map((v) => `<button class="chip" aria-pressed="false" data-v="${v}">${v}</button>`).join("");
    box.addEventListener("click", (e) => {
      const b = e.target.closest(".chip");
      if (!b) return;
      const set = state[key];
      set.has(b.dataset.v) ? set.delete(b.dataset.v) : set.add(b.dataset.v);
      b.setAttribute("aria-pressed", String(set.has(b.dataset.v)));
      render();
    });
  }
}

function updateCounts() {
  $("#countPicked").textContent = state.picked.size;
  $("#trayCount").textContent = state.picked.size;
  $("#tray").hidden = state.picked.size === 0;
}

const VIEW_TEXT = {
  all: ["전체", "실제 화면을 영역별 카드로 나눴습니다. 카드에 마우스를 올리면 AS-IS가 TO-BE로 바뀌고, 누르면 자세히 볼 수 있습니다."],
  picked: ["고른 변경", "고른 카드만 모았습니다. 아래 ‘프롬프트 보기’로 Claude에게 보낼 요청을 만듭니다."],
  design: ["DESIGN.md 바뀜", "디자인 규칙 문서(DESIGN.md)의 문장이 함께 바뀌는 카드입니다. 상세 창의 ‘DESIGN.md’ 탭에서 원문 전·후를 봅니다."],
};

function stageHtml(c) {
  if (c.demo) return `<div class="demo-mini" data-demo="${c.demo}"></div><span class="tag-state">움직임</span>`;

  return `<img class="asis" src="shots/${c.id}-asis.png" alt="" loading="lazy"><img class="tobe" src="shots/${c.id}-tobe.png" alt="" loading="lazy"><span class="wipe"></span><span class="tag-state">AS-IS</span>`;
}

function cardHtml(c, i) {
  const on = state.picked.has(c.id);

  return `
  <article class="card${on ? " picked" : ""}" style="--i:${i}" data-id="${c.id}">
    <button class="card-open" aria-label="${esc(c.id + " " + c.title)} 자세히">
      <div class="stage">${stageHtml(c)}</div>
      <div class="card-body">
        <div class="card-meta"><span class="dot" style="width:7px;height:7px;border-radius:50%;background:${AREA_COLOR[c.area]}"></span><span>${c.area}</span><span class="id">${c.id}</span></div>
        <h3>${esc(c.title)}</h3>
        <div class="card-tags">
          <span class="pill${c.impact === "큰" ? " big" : ""}">영향 ${c.impact}</span>
          ${c.design ? '<span class="pill doc">DESIGN.md</span>' : ""}
          ${c.decision ? '<span class="pill dec">결정 변경</span>' : ""}
        </div>
      </div>
    </button>
    <button class="pick" aria-pressed="${on}" aria-label="${c.id} 고르기">${icon("m5 12 5 5 9-10")}</button>
  </article>`;
}

function render() {
  document.querySelectorAll(".side-link").forEach((b) => b.classList.toggle("active", b.dataset.view === state.view));
  const [title, desc] = VIEW_TEXT[state.view] ?? [state.view, `${state.view} 영역의 카드입니다.`];
  $("#viewTitle").textContent = title;
  $("#viewDescription").textContent = desc;

  state.list = visible();
  const grid = $("#grid");
  const grouped = state.view === "all" || state.view === "picked" || state.view === "design";
  let html = "";
  let i = 0;

  for (const a of AREAS) {
    const cs = state.list.filter((c) => c.area === a);
    if (!cs.length) continue;
    if (grouped) html += `<h2 class="area-head">${a}<small>${cs.length}</small></h2>`;
    html += cs.map((c) => cardHtml(c, i++)).join("");
  }

  grid.innerHTML = html;
  $("#empty").hidden = state.list.length > 0;
  grid.querySelectorAll(".demo-mini").forEach((el) => mountDemo(el, el.dataset.demo, true, true));
}

function togglePick(id) {
  state.picked.has(id) ? state.picked.delete(id) : state.picked.add(id);
  savePicked();
  updateCounts();
  const on = state.picked.has(id);
  document.querySelectorAll(`.card[data-id="${id}"]`).forEach((el) => {
    el.classList.toggle("picked", on);
    el.querySelector(".pick").setAttribute("aria-pressed", String(on));
  });
  if (state.view === "picked") render();
  return on;
}

$("#grid").addEventListener("click", (e) => {
  const card = e.target.closest(".card");
  if (!card) return;
  if (e.target.closest(".pick")) return void toast(togglePick(card.dataset.id) ? `${card.dataset.id} 골랐어요` : `${card.dataset.id} 뺐어요`);
  if (e.target.closest(".card-open")) openDetail(state.list.findIndex((c) => c.id === card.dataset.id));
});

const DEMOS = {
  fade: () => `<div class="frame"><div class="bar title"></div><div class="bar w8"></div><div class="bar"></div><div class="bar w6"></div></div>`,
  stagger: () => `<div class="frame"><div class="tiles">${Array.from({ length: 8 }, (_, n) => `<div class="tile" style="--n:${n}"></div>`).join("")}</div></div>`,
  pulse: () => `<div class="saved"><i>✓</i>저장됨</div>`,
  shake: () => `<div class="login"><div class="in"></div><div class="in"></div><div class="err">로그인명 또는 암호가 맞지 않습니다.</div><div class="btn"></div></div>`,
};

function mountDemo(host, name, animated, loop) {
  host.innerHTML = `<div class="demo">${DEMOS[name]()}</div>`;
  const box = host.firstElementChild;
  if (!animated) return;
  const play = () => { box.classList.remove(`play-${name}`); void box.offsetWidth; box.classList.add(`play-${name}`); };
  play();
  if (loop) host.closest(".card")?.addEventListener("mouseenter", play);
  return play;
}

const detail = $("#detail");
const TABS = [
  ["change", "문제와 변경"],
  ["diff", "차이점"],
  ["refs", "레퍼런스"],
  ["design", "DESIGN.md"],
  ["prompt", "프롬프트"],
];

function openDetail(i) {
  state.index = i;
  state.mode = "slide";
  state.tab = "change";
  fillDetail();
  if (!detail.open) detail.showModal();
}

function fillDetail() {
  const c = state.list[state.index];
  $("#dArea").textContent = c.area;
  $("#dId").textContent = c.id;
  $("#dPos").textContent = `${state.index + 1} / ${state.list.length}`;
  $("#dTitle").textContent = c.title;
  $("#dNote").textContent = c.decision ? `결정 변경 필요 · ${c.decision}` : `대상: ${c.screen}`;
  syncPickButton(c);

  $("#dModes").hidden = !!c.demo;
  document.querySelectorAll("#dModes button").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  renderStage(c);

  const tabs = TABS.filter(([k]) => k !== "design" || c.design);
  $("#dTabs").innerHTML = tabs.map(([k, label]) => `<button role="tab" aria-selected="${k === state.tab}" data-tab="${k}">${label}${k === "design" ? " ✎" : ""}</button>`).join("");
  renderPanel(c);
}

function syncPickButton(c) {
  const on = state.picked.has(c.id);
  const b = $("#dPick");
  b.textContent = on ? "✓ 고른 변경" : "이 변경 고르기";
  b.classList.toggle("on", on);
}

function renderStage(c) {
  const st = $("#dStage");
  st.className = "d-stage";
  st.style.removeProperty("--split");

  if (c.demo) {
    st.classList.add("side");
    st.innerHTML = `<figure><span class="lbl a">AS-IS · 즉시</span><div class="host" data-a></div></figure><figure><span class="lbl b">TO-BE</span><div class="host" data-b></div><button class="replay">다시 재생</button></figure>`;
    mountDemo(st.querySelector("[data-a]"), c.demo, false);
    const host = st.querySelector("[data-b]");
    const play = mountDemo(host, c.demo, true);
    st.querySelector(".replay").addEventListener("click", play);
    return;
  }

  const a = `shots/${c.id}-asis.png`;
  const b = `shots/${c.id}-tobe.png`;

  if (state.mode === "side") {
    st.classList.add("side");
    st.innerHTML = `<figure><span class="lbl a">AS-IS</span><img src="${a}" alt="${esc(c.title)} 지금 화면"></figure><figure><span class="lbl b">TO-BE</span><img src="${b}" alt="${esc(c.title)} 바뀐 화면"></figure>`;
  } else if (state.mode === "asis" || state.mode === "tobe") {
    const tobe = state.mode === "tobe";
    st.innerHTML = `<span class="lbl ${tobe ? "b" : "a"}" style="left:10px;right:auto">${tobe ? "TO-BE" : "AS-IS"}</span><img src="${tobe ? b : a}" alt="">`;
  } else {
    st.innerHTML = `<img src="${a}" alt="${esc(c.title)} 지금 화면"><img class="layer-tobe" src="${b}" alt="${esc(c.title)} 바뀐 화면">
      <span class="lbl a">AS-IS</span><span class="lbl b">TO-BE</span>
      <div class="handle"><button class="knob" role="slider" aria-label="AS-IS와 TO-BE 경계" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">${icon("m9 6-6 6 6 6M15 6l6 6-6 6")}</button></div>`;
    bindSlider(st);
  }
}

function bindSlider(st) {
  const knob = st.querySelector(".knob");
  const set = (pct) => {
    const v = Math.max(0, Math.min(100, pct));
    st.style.setProperty("--split", `${v}%`);
    knob.setAttribute("aria-valuenow", String(Math.round(v)));
  };
  const fromEvent = (e) => {
    const r = st.getBoundingClientRect();
    set(((e.clientX - r.left) / r.width) * 100);
  };

  st.addEventListener("pointerdown", (e) => {
    st.setPointerCapture(e.pointerId);
    st.dataset.drag = "1";
    st.dataset.touched = "1";
    fromEvent(e);
  });
  st.addEventListener("pointermove", (e) => { if (st.dataset.drag) fromEvent(e); });
  st.addEventListener("pointerup", () => delete st.dataset.drag);
  knob.addEventListener("keydown", (e) => {
    const now = Number(knob.getAttribute("aria-valuenow"));
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      st.dataset.touched = "1";
      e.preventDefault();
      e.stopPropagation();
      set(now + (e.key === "ArrowLeft" ? -5 : 5));
    }
  });

  // 처음 열 때 한 번 오가며 무엇이 바뀌는지 보여 준다
  let t0;
  const intro = (ts) => {
    if (st.dataset.touched) return;
    t0 ??= ts;
    const p = Math.min(1, (ts - t0) / 1100);
    set(50 + Math.sin(p * Math.PI * 2) * 22);
    if (p < 1) requestAnimationFrame(intro);
  };
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(intro);
}

function list(items) {
  return `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
}

function renderPanel(c) {
  const p = $("#dPanel");
  const tab = state.tab;

  if (tab === "change") {
    p.innerHTML = `
      ${c.decision ? `<section><p class="callout">이미 확정된 결정과 다릅니다 — ${esc(c.decision)} 고르면 결정 기록에 새 결정을 남기도록 프롬프트에 넣습니다.</p></section>` : ""}
      <section><h4><span class="badge-a">AS-IS</span>지금의 문제</h4>${list(c.problems)}</section>
      <section><h4><span class="badge-b">TO-BE</span>이렇게 바꿉니다</h4>${list(c.changes)}</section>
      <section><h4>다 됐다고 볼 기준</h4>${list(c.done)}</section>
      <section><p class="meta-line">대상 화면: ${esc(c.screen)}</p><p class="meta-line">고칠 파일: ${c.files.map((f) => `<code>${esc(f)}</code>`).join(" ")}</p></section>`;
  } else if (tab === "diff") {
    p.innerHTML = `<table class="diff"><thead><tr><th>항목</th><th>AS-IS</th><th>TO-BE</th></tr></thead><tbody>${c.diffs.map((d) => `<tr><td>${esc(d[0])}</td><td>${esc(d[1])}</td><td>${esc(d[2])}</td></tr>`).join("")}</tbody></table>`;
  } else if (tab === "refs") {
    p.innerHTML = `<div class="refs">${c.refs.map((r) => `<a class="ref" href="${esc(r.url)}" target="_blank" rel="noopener"><b>${esc(r.name)} ${icon("M7 17 17 7M9 7h8v8")}</b><span>${esc(r.take)}</span><small>${esc(r.url)}</small></a>`).join("")}</div>`;
  } else if (tab === "design") {
    p.innerHTML = `<p class="meta-line" style="margin:0 0 10px">이 카드를 고르면 DESIGN.md의 아래 문장을 먼저 고치고 코드에 반영합니다.</p>${mdDiff(c.design)}`;
  } else {
    p.innerHTML = `<div class="copy-row"><button id="copyOne">이 카드 프롬프트 복사</button></div><pre class="code">${esc(cardPrompt(c))}</pre>`;
    $("#copyOne").addEventListener("click", () => copy(cardPrompt(c)));
  }
}

function mdDiff(d) {
  const rows = (text, cls, mark) => text.split("\n").map((l) => `<div class="row ${cls}"><span>${mark}</span><pre>${esc(l)}</pre></div>`).join("");

  return `<div class="mddiff"><div class="sec">DESIGN.md · ${esc(d.section)}</div>${rows(d.before, "del", "−")}${rows(d.after, "add", "+")}</div>`;
}

$("#dTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  state.tab = b.dataset.tab;
  document.querySelectorAll("#dTabs button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  renderPanel(state.list[state.index]);
});

$("#dModes").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mode]");
  if (!b) return;
  state.mode = b.dataset.mode;
  document.querySelectorAll("#dModes button").forEach((x) => x.classList.toggle("active", x === b));
  renderStage(state.list[state.index]);
});

function step(d) {
  const n = state.list.length;
  state.index = (state.index + d + n) % n;
  state.mode = "slide";
  fillDetail();
}

$("#dPrev").addEventListener("click", () => step(-1));
$("#dNext").addEventListener("click", () => step(1));
$("#dClose").addEventListener("click", () => detail.close());
$("#dPick").addEventListener("click", () => {
  const c = state.list[state.index];
  togglePick(c.id);
  syncPickButton(c);
});
detail.addEventListener("click", (e) => { if (e.target === detail) detail.close(); });
detail.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea, .knob")) return;
  if (e.key === "ArrowRight") step(1);
  if (e.key === "ArrowLeft") step(-1);
});

// 사진 밖(정보 칸·머리)을 좌우로 밀면 다음·이전 카드
let swipe = null;
for (const zone of [$("#dInfo"), detail.querySelector(".d-head")]) {
  zone.addEventListener("pointerdown", (e) => { if (!e.target.closest("button, a")) swipe = { x: e.clientX, y: e.clientY }; });
  zone.addEventListener("pointerup", (e) => {
    if (!swipe) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  });
}

function cardPrompt(c) {
  const out = [
    `[${c.id}] ${c.title}`,
    `- 대상 화면: ${c.screen}`,
    `- 관련 파일: ${c.files.join(", ")}`,
    "- 지금의 문제:",
    ...c.problems.map((x) => `  · ${x}`),
    "- 이렇게 바꾼다:",
    ...c.changes.map((x) => `  · ${x}`),
  ];

  if (c.design) out.push(`- DESIGN.md 「${c.design.section}」 규칙을 먼저 고친다.`, "  지금:", ...c.design.before.split("\n").map((l) => `    ${l}`), "  바꿀 문장:", ...c.design.after.split("\n").map((l) => `    ${l}`));
  if (c.decision) out.push(`- 확정 결정과 충돌: ${c.decision} 결정 기록에 새 A-번호로 남기고 PRD·추적표를 함께 고친다.`);
  if (c.demo) out.push("- 움직임은 prefers-reduced-motion: reduce에서 끈다.");
  out.push(`- 참고: ${c.refs.map((r) => `${r.name}(${r.url}) — ${r.take}`).join(" / ")}`);
  if (!c.demo) out.push(`- 비교 사진: redesign-board/site/shots/${c.id}-asis.png → ${c.id}-tobe.png (TO-BE는 시안이다. 구현은 기존 컴포넌트·토큰 구조에 맞춘다.)`);
  out.push("- 완료 기준:", ...c.done.map((x) => `  · ${x}`));

  return out.join("\n");
}

const ORDER = ["디자인 규칙", "공통 틀", "홈", "로그인", "보고서", "실험·배합", "관리", "움직임"];

function fullPrompt(cards) {
  const sorted = [...cards].sort((a, b) => ORDER.indexOf(a.area) - ORDER.indexOf(b.area));
  const ymd = new Date().toISOString().slice(2, 10).replaceAll("-", "");

  return [
    `케미존 ELN 리디자인: 비교판(redesign-board)에서 고른 변경 ${sorted.length}개를 구현해줘.`,
    "",
    "작업 방식",
    `1. main에서 새 브랜치(design/apply-redesign-${ymd})를 따서 시작한다.`,
    "2. 변경 하나 = 커밋 하나. 순서는 아래 목록 순서(DESIGN.md 규칙 → 공통 틀 → 각 화면 → 움직임)를 따른다.",
    "3. DESIGN.md를 바꾸는 항목은 문서를 먼저 고치고, 같은 커밋에서 styles.css 토큰과 tokens.test.ts·flat-design e2e 등 규칙을 고정한 시험을 새 규칙에 맞게 고친다.",
    "4. CLAUDE.md 규칙을 지킨다. 확정 결정(A-번호)과 다른 항목은 docs/decisions/decision-log.md에 새 결정으로 남기고 PRD·추적표를 같이 고친다. CHANGELOG.md에 날짜와 한 줄 요약을 남긴다.",
    "5. 토큰(색·간격·글자·둥글기)만 쓰고 새 값이 필요하면 먼저 물어본다. 휴대폰 폭(390px)에서도 확인한다.",
    "6. 다 끝나면 backend pytest, frontend typecheck·test:unit·test:e2e를 돌리고 화면 사진(PC·휴대폰)과 함께 결과를 알려 줘.",
    "",
    "변경 목록",
    "",
    ...sorted.map((c, i) => `${i + 1}. ${cardPrompt(c)}\n`),
  ].join("\n");
}

const promptDialog = $("#promptDialog");

$("#trayPrompt").addEventListener("click", () => {
  const cards = CARDS.filter((c) => state.picked.has(c.id));
  $("#pTitle").textContent = `고른 변경 ${cards.length}개로 수정 요청`;
  $("#pList").innerHTML = cards.sort((a, b) => ORDER.indexOf(a.area) - ORDER.indexOf(b.area)).map((c) => `<li><span>${c.id}</span> ${esc(c.title)}${c.design ? " · DESIGN.md" : ""}</li>`).join("");
  $("#pText").textContent = fullPrompt(cards);
  promptDialog.showModal();
});
$("#pClose").addEventListener("click", () => promptDialog.close());
$("#pCopy").addEventListener("click", () => copy($("#pText").textContent));
promptDialog.addEventListener("click", (e) => { if (e.target === promptDialog) promptDialog.close(); });
$("#trayClear").addEventListener("click", () => {
  if (!confirm(`고른 변경 ${state.picked.size}개를 모두 뺄까요?`)) return;
  state.picked.clear();
  savePicked();
  updateCounts();
  render();
});

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  toast("복사했어요");
}

$("#search").addEventListener("input", (e) => {
  state.query = e.target.value;
  render();
});
addEventListener("keydown", (e) => {
  if (e.key === "/" && !e.target.closest("input, textarea") && !document.querySelector("dialog[open]")) {
    e.preventDefault();
    $("#search").focus();
  }
});

renderNav();
render();
