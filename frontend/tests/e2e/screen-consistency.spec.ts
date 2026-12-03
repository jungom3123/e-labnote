import { expect, type Page, test } from "@playwright/test";
import { E2E_MEMBER, E2E_USER } from "./e2e-user";
import { apiCall, createProject, loginAs, newReport, setRoles, submitVia } from "./helpers";

// T44 / AT-175: 화면 공통 배치(A-130). 화면마다 머리·구역·아이콘 버튼·인라인 스타일이 같은 규칙을 따르는지 본다.

type Screen = {
  name: string;
  batch: "A" | "B";
  go: (page: Page) => Promise<void>;
  ready?: (page: Page) => Promise<void>;
  gap16?: boolean; // 머리 바로 아래가 첫 구역(.panel)인 화면: 선이 머리 아래 16px
  optionalPanel?: boolean; // 데이터가 없으면 구역이 없는 화면(알림)
  user?: typeof E2E_MEMBER; // 이 사용자로 로그인해 잰다(seed는 시험 연구원으로 먼저 실행)
  seed?: (page: Page) => Promise<void>;
};

const url = (hash: string) => async (page: Page) => { await page.goto(`/${hash}`); };

async function submittedNote(page: Page) {
  await setRoles(page, E2E_MEMBER.login, { approver: true });

  try {
    const m = (await apiCall(page, "GET", "/users")).json.data.find((u: { login_name: string }) => u.login_name === E2E_MEMBER.login);
    const created = (await apiCall(page, "POST", "/notes", { work_date: "2026-07-02" })).json.data;

    const saved = (await apiCall(page, "PATCH", `/notes/${created.note_id}/draft`, {
      __ifMatch: created.etag, title: "배치 시험", purpose: "화면 공통", result_summary: "요약", no_experiments: true,
    })).json.data;

    await submitVia(page, created.note_id, saved.draft_version, m.id);

    return String(created.note_id);
  } finally {
    await setRoles(page, E2E_MEMBER.login, { author: true });
  }
}

const SCREENS: Screen[] = [
  { name: "내 보고서", batch: "A", go: url("#/daily"), gap16: true },
  { name: "보고서 찾기", batch: "A", go: url("#/search"), gap16: true },
  { name: "템플릿", batch: "A", go: url("#/templates"), gap16: true },
  {
    name: "알림", batch: "A", go: url("#/notifications"), optionalPanel: true,
    ready: async (page) => { await expect(page.locator(".page section.panel").first()).toBeVisible(); },
    user: E2E_MEMBER, seed: async (page) => { await submittedNote(page); await submittedNote(page); }, // 검토 요청 알림 두 묶음
  },
  {
    name: "프로젝트", batch: "A", gap16: true, // 폴더 묶음이 둘 이상이어야 묶음 사이를 잴 수 있다
    go: async (page) => {
      const f = (await apiCall(page, "POST", "/folders", { name: "배치 폴더" })).json.data.id;

      await createProject(page, { code: "SC0", name: "폴더 안", folder_id: f });
      await createProject(page, { code: "SC9", name: "폴더 밖" });
      await page.goto("/#/projects");
    },
    ready: async (page) => { await expect(page.getByRole("button", { name: /SC9/ })).toBeVisible(); },
  },
  {
    name: "보고서 편집", batch: "A", gap16: true,
    go: async (page) => { await newReport(page); },
  },
  {
    name: "보고서 열람", batch: "A", gap16: true,
    go: async (page) => { const id = await submittedNote(page); await page.goto(`/#/notes/${id}`); },
    ready: async (page) => { await expect(page.getByRole("region", { name: "선택한 개정본" })).toBeVisible(); },
  },
  { name: "검토하기", batch: "B", go: url("#/reviews"), gap16: true },
  { name: "실험·원료", batch: "B", go: url("#/catalog"), gap16: true }, // 머리 아래 문단이 없다(T48-g)
  {
    name: "실험", batch: "B", gap16: false,
    go: async (page) => {
      const pid = (await createProject(page, { code: "SC1", name: "배치 시험" })).json.data.id;
      const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "배치 실험" })).json.data;

      await page.goto(`/#/experiments/${exp.id}`);
    },
  },
  {
    name: "실험(행·열 있음)", batch: "B", gap16: false, // T48-f: 행·결과 열이 있는 표의 구역 간격
    go: async (page) => {
      const pid = (await createProject(page, { code: "SC3", name: "배치 행" })).json.data.id;
      const t = (await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
      const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;

      await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" });
      await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: "10" }, remark: "" });
      await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: "11" }, remark: "" });

      const item = (await apiCall(page, "POST", "/measurement-items", { name: "SC점도", unit: "cP", kind: "NUMBER", grade_options: [] })).json.data.id;
      const tpl = (await apiCall(page, "POST", "/measurement-templates", { name: "SC 템플릿" })).json.data.id;

      await apiCall(page, "POST", `/measurement-templates/${tpl}/versions`, { item_ids: [item] });

      const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-02", title: "배치 행 실험" })).json.data;
      const cur = (await apiCall(page, "GET", `/experiments/${exp.id}`)).json.data;
      const link = await apiCall(page, "POST", `/experiments/${exp.id}/formulation-links`, { expected_row_version: cur.row_version, slot_id: cur.slots[0].id, text: "SC3-U-001~002" });

      expect(link.status).toBe(200);
      await page.goto(`/#/experiments/${exp.id}`);
      await page.getByRole("region", { name: "결과 데이터" }).getByLabel("측정 템플릿").selectOption({ label: "SC 템플릿" });
    },
    ready: async (page) => { await expect(page.getByRole("table", { name: "결과 표" })).toBeVisible(); },
  },
  {
    name: "배합표", batch: "B", gap16: true,
    go: async (page) => {
      const pid = (await createProject(page, { code: "SC2", name: "배치 배합" })).json.data.id;
      const t = (await apiCall(page, "POST", `/projects/${pid}/formulation-tables`, { name: "상도", role: "상도", code: "U" })).json.data.id;
      const col = (await apiCall(page, "POST", `/formulation-tables/${t}/columns`, { name: "수지", kind: "NUMBER" })).json.data.id;

      await apiCall(page, "PUT", `/formulation-tables/${t}/unit`, { unit: "g" });
      await apiCall(page, "POST", `/formulation-tables/${t}/rows`, { cells: { [col]: "10" }, remark: "" });
      await page.goto("/#/formulations");
      await page.getByRole("combobox", { name: "프로젝트" }).selectOption({ label: "SC2 · 배치 배합" });
    },
    ready: async (page) => { await expect(page.getByRole("table", { name: "배합표" })).toBeVisible(); },
  },
  { name: "측정 결과", batch: "B", go: url("#/analytics"), gap16: true },
  {
    name: "사용자·권한", batch: "B", go: url("#/permissions"), gap16: true,
    ready: async (page) => { await expect(page.getByRole("table", { name: "사용자" }).getByRole("row").nth(2)).toBeVisible(); }, // 사람 한 줄 표(A-210)
  },
  { name: "변경 이력", batch: "B", go: url("#/audit"), gap16: true },
  { name: "서버·백업", batch: "B", go: url("#/operations"), gap16: false }, // 머리 아래 전체 상태 한 줄
  { name: "전체 보기", batch: "B", go: url("#/overview"), gap16: true, // 머리 아래 문단이 없다
    ready: async (page) => { await expect(page.getByRole("tree").first()).toBeVisible(); } },
];

type Metrics = {
  h1Count: number; h1InHead: boolean; h1: string[]; head: { x: number; y: number; w: number; h: number; bt: string; bb: string } | null;
  cardBorders: string[]; firstPanel: { top: number; bt: string } | null; headBottom: number;
  details: number; badStyle: string[]; iconProblems: string[]; primaries: number;
  sectionGaps: string[]; groupGaps: string[]; formGroupGaps: string[]; leftBorders: string[]; rowBottoms: string[]; checks: string[]; fieldCaptions: string[];
};

async function measure(page: Page): Promise<Metrics> {
  // 화면 전환(A-212)이 끝난 뒤 잰다: 진행 중인 애니메이션의 finished를 기다린다(시간으로 기다리지 않는다)
  // 스켈레톤(T57)이 사라지며 취소된 애니메이션은 finished가 거부되고, 끝없는 맥박은 끝나지 않으므로 둘 다 건너뛴다
  await expect(page.locator(".skeleton")).toHaveCount(0);
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));

  return page.evaluate(() => {
    // 보고서 작성 머리 위의 경로 줄(A-203)은 머리 높이에서 뺀다: 줄 높이 + 줄 사이 + 아래 여백(음수)
    // 보고서 열람 머리 아래 한 줄(A-206)도 같다: 줄 높이 + 줄 사이 + 위 여백(음수)
    const crumbH = (head: Element) => [...head.querySelectorAll(":scope > .crumb, :scope > .sub")].reduce((sum, c) => {
      const cs = getComputedStyle(c);

      return sum + c.getBoundingClientRect().height + parseFloat(getComputedStyle(head).rowGap) + parseFloat(cs.marginBottom) + parseFloat(cs.marginTop);
    }, 0);

    const main = document.querySelector(".page")!;

    const visible = (e: Element) => {
      const r = e.getBoundingClientRect();

      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
    };

    const h1s = [...main.querySelectorAll("h1")];
    const h1 = h1s[0];
    const head = h1?.closest(".page-head") ?? null;
    const hr = head?.getBoundingClientRect();
    const cs = (e: Element | null, ...p: string[]) => (e ? p.map((k) => getComputedStyle(e).getPropertyValue(k)) : []);
    const panel = [...main.querySelectorAll(".panel")].find((p) => visible(p)) ?? null;
    const own = (e: Element) => e.getAttribute("style") ?? "";

    const badStyle = [...main.querySelectorAll("[style]")].flatMap((e) =>
      !e.closest(".rich-body") && /(font-size|font-weight|margin|display|gap)\s*:/.test(own(e)) ? [`${e.tagName.toLowerCase()}[${own(e)}]`] : []);

    const iconProblems = [...main.querySelectorAll<HTMLElement>("button, a.button, a.icon-button")]
      .flatMap((e) => {
        if (!visible(e) || e.matches("button.hint, button.fab, button.switch")) return [];

        const tip = e.querySelector('[role="tooltip"]');
        const text = [...e.childNodes].reduce((acc, n) => (n === tip ? acc : acc + (n.textContent ?? "")), "").trim();

        if (text) return [];

        const name = e.getAttribute("aria-label") ?? "";

        return name && tip?.textContent === name ? [] : [`${e.outerHTML.slice(0, 80)}`];
      });

    const desc = (e: Element) => `${e.tagName.toLowerCase()}[${(e.getAttribute("aria-label") ?? e.querySelector("h2, h3")?.textContent ?? e.textContent ?? "").trim().slice(0, 24)}]`;

    // 화면에 보이는 순서 기준의 앞 형제: 흐름에서 빠진(fixed·sticky·absolute) 요소와 크기 0 요소는 건너뛴다
    const prevFlow = (e: Element) => {
      for (let p = e.previousElementSibling; p; p = p.previousElementSibling) {
        const r = p.getBoundingClientRect();

        if (!["fixed", "sticky", "absolute"].includes(getComputedStyle(p).position) && r.width > 0 && r.height > 0) return p;
      }

      return null;
    };

    const sectionGaps = [...main.querySelectorAll(".panel:not(.quiet)")].flatMap((e) => {
      const p = prevFlow(e);

      if (!p || !visible(e)) return [];

      const gap = e.getBoundingClientRect().top - p.getBoundingClientRect().bottom;
      const st = getComputedStyle(e);

      return Math.abs(gap - 16) > 1 || st.borderTopWidth !== "1px" || st.paddingTop !== "24px" ? [`${desc(e)} gap=${gap} bt=${st.borderTopWidth} pt=${st.paddingTop}`] : [];
    });

    const groupGaps = [...main.querySelectorAll(":is(.panel:not(.form-groups), .stack) > :is(h3, .panel.quiet)")]
      .concat([...main.querySelectorAll(":is(.panel:not(.form-groups), .stack) > *")].filter((e) => e.firstElementChild?.tagName === "H3"))
      .filter((e, i, all) => all.indexOf(e) === i)
      .flatMap((e) => {
        const p = prevFlow(e);

        if (!p || !visible(e) || p.tagName === "H2") return [];

        const gap = e.getBoundingClientRect().top - p.getBoundingClientRect().bottom;

        return Math.abs(gap - 32) > 1 ? [`${desc(e)} gap=${gap}`] : [];
      });

    const formGroupGaps = [...main.querySelectorAll(".panel.form-groups")].flatMap((e) => (getComputedStyle(e).rowGap === "32px" ? [] : [`${desc(e)} row-gap=${getComputedStyle(e).rowGap}`]));

    // 구역 = 흰 면 + 1px 선(A-195). 구역 안의 구역·조용한 묶음은 면·옆 선이 없다(상자 안에 상자 금지)
    const leftBorders = [...main.querySelectorAll(".panel")].flatMap((e) => {
      const want = e.matches(".quiet") || e.parentElement?.closest(".panel") ? "0px" : "1px";
      const bl = getComputedStyle(e).borderLeftWidth;

      return bl === want ? [] : [`${desc(e)} bl=${bl} want=${want}`];
    });

    const bottom = (e: Element) => e.getBoundingClientRect().bottom;

    // T48-g(A-176, D-79): 입력칸 안·바로 아래의 설명글은 안내 자리·오류·상태·경고 띠만 허용한다
    const ALLOWED = '.field-msg, .field-error, [role="status"], [role="alert"], [aria-live], .notice, [role="tooltip"], .label-row, .check-text, .sr-only, [data-keep-caption]';

    const fieldCaptions = [...main.querySelectorAll("small, p, span.caption, .caption, .help")].flatMap((e) => {
      if (!e.textContent?.trim() || !visible(e) || e.closest(ALLOWED)) return [];

      const prev = e.previousElementSibling;
      const near = e.closest("label") || e.parentElement?.matches(".field, .field-row, .combo") || prev?.matches("label, .field, .field-row");

      return near ? [`${e.tagName.toLowerCase()}[${e.textContent.trim().slice(0, 24)}]`] : [];
    });

    const rowBottoms = [...main.querySelectorAll(".field-row")].flatMap((row) => [...row.children].flatMap((c) => {
      const input = c.matches("label, .field") ? c.querySelector(":scope > input:not([type=checkbox], [type=radio]), :scope > select") : null;

      return input && visible(input) && Math.abs(bottom(input) - bottom(c)) > 1 ? [`${desc(c)} input=${bottom(input)} box=${bottom(c)}`] : [];
    }));

    const checks = [...main.querySelectorAll("label > input[type=checkbox], label > input[type=radio]")].flatMap((input) => {
      if (!visible(input)) return [];

      const r = input.getBoundingClientRect();
      const walker = document.createTreeWalker(input.parentElement!, NodeFilter.SHOW_TEXT);
      let range: DOMRect | null = null;

      for (let n = walker.nextNode(); n && !range; n = walker.nextNode()) {
        if (n.textContent?.trim()) { const g = document.createRange(); g.selectNodeContents(n); range = g.getBoundingClientRect(); }
      }

      const label = `${input.getAttribute("aria-label") ?? input.parentElement!.textContent?.trim().slice(0, 20)}`;
      const bad = Math.abs(r.width - 18) > 0.5 || Math.abs(r.height - 18) > 0.5 || (range && (range.left < r.right - 0.5 || Math.abs((range.top + range.bottom) / 2 - (r.top + r.bottom) / 2) > 2));

      return bad ? [`${label} ${r.width}x${r.height} text.left=${range?.left} input.right=${r.right} dy=${range ? (range.top + range.bottom) / 2 - (r.top + r.bottom) / 2 : "-"}`] : [];
    });

    return {
      sectionGaps, groupGaps, formGroupGaps, leftBorders, rowBottoms, checks, fieldCaptions,
      h1Count: h1s.length, h1InHead: !!head, h1: cs(h1 ?? null, "font-size", "line-height", "font-weight"),
      head: hr ? { x: hr.x, y: hr.y, w: hr.width, h: hr.height - crumbH(head!), bt: cs(head, "border-top-width")[0], bb: cs(head, "border-bottom-width")[0] } : null,
      cardBorders: [...main.querySelectorAll(".note-card")].flatMap((c) => cs(c, "border-top-width", "border-bottom-width")),
      firstPanel: panel ? { top: panel.getBoundingClientRect().top, bt: cs(panel, "border-top-width")[0] } : null,
      headBottom: hr ? hr.bottom : 0,
      details: main.querySelectorAll("details, summary").length,
      badStyle, iconProblems,
      primaries: [...main.querySelectorAll(".primary")].filter(visible).length,
    };
  });
}

let reference: { x: number; y: number; w: number; h: number } | null = null;

for (const s of SCREENS) {
  test(`화면 공통 배치: ${s.name}`, async ({ page: first, browser }) => {
    let page = first;

    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAs(page, E2E_USER);

    if (!reference) {
      await page.goto("/#/daily");
      await expect(page.locator(".page h1")).toHaveText("내 보고서");
      const m = await measure(page);

      reference = { x: m.head!.x, y: m.head!.y, w: m.head!.w, h: m.head!.h };
    }

    if (s.seed) await s.seed(page);

    if (s.user) {
      page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
      await loginAs(page, s.user);
    }

    await s.go(page);
    await expect(page.locator(".page h1").first()).toBeVisible();
    await s.ready?.(page);
    const m = await measure(page);

    expect(m.h1Count, "h1 하나").toBe(1);
    expect(m.h1InHead, "h1이 .page-head 안").toBe(true);
    expect(m.h1, "h1 24/36/600").toEqual(["24px", "36px", "600"]);
    expect(m.head!.h, "머리 높이").toBeGreaterThanOrEqual(44 - 1);
    expect(m.head!.h, "머리 높이").toBeLessThanOrEqual(44 + 1);
    expect(Math.abs(m.head!.x - reference.x), "머리 x").toBeLessThanOrEqual(1);
    expect(Math.abs(m.head!.y - reference.y), "머리 y").toBeLessThanOrEqual(1);
    expect(Math.abs(m.head!.w - reference.w), "머리 너비").toBeLessThanOrEqual(1);
    expect([m.head!.bt, m.head!.bb], "머리 테두리 없음").toEqual(["0px", "0px"]);
    expect(m.cardBorders.every((b) => b === "0px"), ".note-card 테두리 없음").toBe(true);

    if (!s.optionalPanel || m.firstPanel) expect(m.firstPanel?.bt, "첫 구역 위 선 1px").toBe("1px");

    if (s.gap16) expect(Math.abs(m.firstPanel!.top - m.headBottom - 16), "머리 아래 16px").toBeLessThanOrEqual(1);

    expect(m.details, "details·summary 없음").toBe(0);
    expect(m.badStyle, "인라인 style").toEqual([]);
    expect(m.iconProblems, "글자 없는 버튼은 이름 = 툴팁").toEqual([]);
    expect(m.primaries, "주요 버튼").toBeLessThanOrEqual(1);

    // T45(A-131~A-135): 배치 좌표 검사
    expect.soft(m.sectionGaps, "구역 사이 16px·위 선 1px·위 여백 24px").toEqual([]);
    expect.soft(m.groupGaps, "구역 안 묶음 사이 32px").toEqual([]);
    expect.soft(m.formGroupGaps, "입력 묶음 row-gap 32px").toEqual([]);
    expect.soft(m.leftBorders, "구역 왼쪽 선 없음").toEqual([]);
    expect.soft(m.rowBottoms, "한 줄 입력칸 아래 선").toEqual([]);
    expect.soft(m.checks, "체크박스·라디오 18px·글자 위치").toEqual([]);
    expect.soft(m.fieldCaptions, "입력칸 아래 설명글").toEqual([]);

    // 머리줄은 한 줄(안내 줄은 제외): 연결 신호까지 같은 줄에 있다
    const oneRow = (p: Page) => p.evaluate(() => {
      const head = document.querySelector(".app-header")!;
      const notice = head.querySelector(":scope > .notice")?.getBoundingClientRect().height ?? 0;

      return head.getBoundingClientRect().height - notice;
    });

    expect(await oneRow(page), "머리줄 한 줄(1280px)").toBeLessThanOrEqual(70);

    // 375px: 누르는 영역 44px, 가로 넘침 없음
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(page.locator(".app-header").getByRole("button", { name: "메뉴" })).toBeVisible(); // 좁은 화면으로 바뀐 뒤에 잰다
    await expect(page.locator(".page h1").first()).toBeVisible();

    const small = await page.evaluate(() => {
      const main = document.querySelector(".page")!;

      const short = [...main.querySelectorAll<HTMLElement>("button, a.button, td > a, select, input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden])")].flatMap((e) => {
        const r = e.getBoundingClientRect();

        return r.width > 0 && r.height > 0 && r.height < 43.5 && !e.closest(".rich-body") && !e.matches("button.hint")
          ? [`${e.tagName.toLowerCase()} ${e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 20)} h=${r.height}`] : [];
      });

      // 자료 표 칸은 한 줄(글자가 한 자씩 꺾이지 않게 표가 가로로 넘긴다)
      const wrapping = [...main.querySelectorAll("th, td")].filter((c) => !c.closest(".rich-body, .note-body") && getComputedStyle(c).whiteSpace !== "nowrap").length;

      return { short, wrapping, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });

    expect(small.short, "44px 미만 누르는 영역").toEqual([]);
    expect(small.over, "가로 넘침").toBeLessThanOrEqual(1);
    expect(small.wrapping, "줄바꿈되는 표 칸").toBe(0);
    expect(await oneRow(page), "머리줄 한 줄(375px)").toBeLessThanOrEqual(70);
  });
}
