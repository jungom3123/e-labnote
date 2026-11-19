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
  { name: "알림", batch: "A", go: url("#/notifications"), optionalPanel: true },
  { name: "프로젝트", batch: "A", go: url("#/projects"), gap16: true },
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
  { name: "실험·원료", batch: "B", go: url("#/catalog"), gap16: false }, // 머리 아래 한 줄 설명이 있다
  {
    name: "실험", batch: "B", gap16: false,
    go: async (page) => {
      const pid = (await createProject(page, { code: "SC1", name: "배치 시험" })).json.data.id;
      const exp = (await apiCall(page, "POST", "/experiments", { project_id: pid, work_date: "2026-06-01", title: "배치 실험" })).json.data;

      await page.goto(`/#/experiments/${exp.id}`);
    },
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
  { name: "사용자·권한", batch: "B", go: url("#/permissions"), gap16: true },
  { name: "변경 이력", batch: "B", go: url("#/audit"), gap16: true },
  { name: "서버·백업", batch: "B", go: url("#/operations"), gap16: false }, // 머리 아래 전체 상태 한 줄
];

type Metrics = {
  h1Count: number; h1InHead: boolean; h1: string[]; head: { x: number; y: number; w: number; h: number; bt: string; bb: string } | null;
  cardBorders: string[]; firstPanel: { top: number; bt: string } | null; headBottom: number;
  details: number; badStyle: string[]; iconProblems: string[]; primaries: number;
};

async function measure(page: Page): Promise<Metrics> {
  return page.evaluate(() => {
    const main = document.querySelector("main.page")!;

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
        if (!visible(e) || e.matches("button.hint, button.fab")) return [];

        const tip = e.querySelector('[role="tooltip"]');
        const text = [...e.childNodes].reduce((acc, n) => (n === tip ? acc : acc + (n.textContent ?? "")), "").trim();

        if (text) return [];

        const name = e.getAttribute("aria-label") ?? "";

        return name && tip?.textContent === name ? [] : [`${e.outerHTML.slice(0, 80)}`];
      });

    return {
      h1Count: h1s.length, h1InHead: !!head, h1: cs(h1 ?? null, "font-size", "line-height", "font-weight"),
      head: hr ? { x: hr.x, y: hr.y, w: hr.width, h: hr.height, bt: cs(head, "border-top-width")[0], bb: cs(head, "border-bottom-width")[0] } : null,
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
  test(`화면 공통 배치: ${s.name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAs(page, E2E_USER);

    if (!reference) {
      await page.goto("/#/daily");
      await expect(page.locator("main.page h1")).toHaveText("내 보고서");
      const m = await measure(page);

      reference = { x: m.head!.x, y: m.head!.y, w: m.head!.w, h: m.head!.h };
    }

    await s.go(page);
    await expect(page.locator("main.page h1").first()).toBeVisible();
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

    // 375px: 누르는 영역 44px, 가로 넘침 없음
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(page.locator("main.page h1").first()).toBeVisible();

    const small = await page.evaluate(() => {
      const main = document.querySelector("main.page")!;

      const short = [...main.querySelectorAll<HTMLElement>("button, a.button, select, input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden])")].flatMap((e) => {
        const r = e.getBoundingClientRect();

        return r.width > 0 && r.height > 0 && r.height < 43.5 && !e.closest(".rich-body") && !e.matches("button.hint")
          ? [`${e.tagName.toLowerCase()} ${e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 20)} h=${r.height}`] : [];
      });

      return { short, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });

    expect(small.short, "44px 미만 누르는 영역").toEqual([]);
    expect(small.over, "가로 넘침").toBeLessThanOrEqual(1);
  });
}
