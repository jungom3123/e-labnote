import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// AT-231 (A-176, D-79): 설명글은 Hint(?·i)나 안내 자리(.field-msg)에 둔다.
// <small>·.caption·.help 요소는 자료 값이나 상태 표시일 때만 허용 목록에 이유와 함께 둘 수 있다.
const ROOT = join(__dirname, "..");

// [파일 경로(src 기준), 그 줄에 들어 있는 글자 조각, 이유] — 줄 번호는 쓰지 않는다
const ALLOWED: [string, string, string][] = [
  ["features/experiments/ResultTable.tsx", "집계 제외", "값마다 달라지는 상태"],
  ["features/search/SearchPage.tsx", "{r.display_number}", "자료 값(보고서 번호, A-196)"],
  ["features/auth/ResetLinkBox.tsx", "한 번만 표시돼요", "O-99 임시 기준: 지금 한 번만 보이는 값에 붙은 경고"],
  ["features/workspace/TabSidebar.tsx", "SIDE[pane]", "탭이 어느 칸에 보이는지(상태)"],
  ["features/operations/OperationsPage.tsx", "검사 엔진", "자료 값"],
  ["features/operations/OperationsPage.tsx", "m.last_duration_seconds", "자료 값"],
  ["features/operations/OperationsPage.tsx", "m.duration_seconds", "자료 값"],
  ["features/operations/OperationsPage.tsx", "회 중앙값", "지표의 단위·설명"],
  ["features/operations/OperationsPage.tsx", "이 화면을 연 뒤의 기록", "추세 그림의 범위"],
  ["features/operations/OperationsPage.tsx", "기다리는 작업 없음", "상태"],
  ["features/operations/OperationsPage.tsx", "처리기 응답 기록 없음", "상태"],
  ["features/operations/OperationsPage.tsx", "{x.path}", "자료 값(폴더 경로)"],
  ["features/operations/OperationsPage.tsx", "앱 버전 {dash.app_version}", "자료 값(앱 버전·점검 시각, A-211)"],
  ["features/reviews/ReviewInbox.tsx", "스냅샷 지문", "자료 값"],
  ["features/formulation-table/MaterialCombobox.tsx", "m.supplier_name", "제안 목록의 자료 값"],
  ["features/formulation-table/FormulationTablePage.tsx", "배합표 {counts", "자료 값(배합표 수, A-208)"],
  ["features/home/LauncherEditor.tsx", "{moved}", "옮긴 결과를 알리는 상태 영역"],
  ["features/home/LauncherGrid.tsx", "launcher-status", "할 일 상태(작성 중 n, A-197)"],
  ["features/reports/IncludedExperiments.tsx", "발췌 {record(e)}", "자료 값"],
  ["features/reports/IncludedExperiments.tsx", "이전 대표 배합", "옛 자료 값"],
  ["features/reports/ExcerptDialog.tsx", "o.preview", "자료 값(내용 미리보기)"],
  ["features/reports/ReportsPage.tsx", "{r.display_number}", "자료 값(보고서 번호, A-201)"],
  ["features/feedback/ConfirmDialog.tsx", "props.detail", "되돌릴 수 없는 동작 앞에서 반드시 보여야 하는 결과 안내"],
  ["features/extraction-preview/ExtractionDialog.tsx", "s.locator", "자료 값(추출 위치)"],
];

const FOUND = /<small\b|className="[^"]*\b(caption|help)\b[^"]*"/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);

    if (statSync(p).isDirectory()) return sources(p);

    return name.endsWith(".tsx") && !name.endsWith(".test.tsx") ? [p] : [];
  });
}

const found = sources(ROOT).flatMap((p) => readFileSync(p, "utf-8").split("\n").flatMap((text, i) => (FOUND.test(text) ? [{ file: relative(ROOT, p).replaceAll("\\", "/"), line: i + 1, text }] : [])));

describe("설명글 정적 검사", () => {
  it("<small>·caption·help는 모두 허용 목록에 있다", () => {
    const bad = found.filter((f) => !ALLOWED.some(([file, snippet]) => file === f.file && f.text.includes(snippet)));

    expect(bad.map((f) => `설명글은 Hint(?·i)나 안내 자리(.field-msg)로 옮기세요. 자료 값·상태 표시면 허용 목록에 이유를 적어 더하세요: ${f.file}:${f.line}`)).toEqual([]);
  });

  it("허용 목록의 항목이 소스에 모두 남아 있다", () => {
    const stale = ALLOWED.filter(([file, snippet]) => !found.some((f) => f.file === file && f.text.includes(snippet)));

    expect(stale.map(([file, snippet]) => `${file}: ${snippet}`)).toEqual([]);
  });
});
