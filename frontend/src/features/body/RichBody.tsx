import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { Selection } from "@tiptap/pm/state";
import { TableCell, TableHeader, TableKit } from "@tiptap/extension-table";
import type { Node } from "@tiptap/pm/model";
import { CellSelection, cellAround, mergeCells, selectedRect, splitCell } from "@tiptap/pm/tables";
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { KeyboardEvent, MutableRefObject, ReactNode, useEffect, useId, useRef, useState } from "react";
import { DocNode } from "./doc";
import { Mention, MENTION_URL, resolveMention } from "./mention";
import { ApiError } from "../../api/client";
import { CELL_FORMATS, CELL_FORMAT_NAMES, CellFormatName, cellToken } from "./tableFormat";

// 칸 서식 속성(bg·size·bw·bc) → data-* 토큰. 붙여넣은 HTML은 목록에 있는 data-* 값만 읽는다(style은 읽지 않는다).
const formatAttributes = () =>
  Object.fromEntries(CELL_FORMAT_NAMES.map((name) => [name, {
    default: null,
    parseHTML: (el: HTMLElement) => cellToken(name, name === "bw" ? Number(el.getAttribute("data-bw")) : el.getAttribute(`data-${name}`)),
    renderHTML: (attrs: Node["attrs"]) => (attrs[name] == null ? {} : { [`data-${name}`]: String(attrs[name]) }),
  }]));

// 붙여넣은 colspan/rowspan은 1..100 정수로, colwidth는 양의 정수 목록 또는 null로 바로잡는다(서버가 거부하는 값이 자동 저장을 막지 않게).
const clampSpan = (el: HTMLElement, name: string) => {
  const n = Math.trunc(Number(el.getAttribute(name)));

  return Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : 1;
};

type Parent = Record<string, { parseHTML?: (el: HTMLElement) => number[] | number | null }>;

const cellAttributes = (parent: Parent | undefined) => ({
  ...parent,
  colspan: { ...parent?.colspan, default: 1, parseHTML: (el: HTMLElement) => clampSpan(el, "colspan") },
  rowspan: { ...parent?.rowspan, default: 1, parseHTML: (el: HTMLElement) => clampSpan(el, "rowspan") },
  colwidth: {
    ...parent?.colwidth,
    parseHTML: (el: HTMLElement) => {
      const w = parent?.colwidth?.parseHTML?.(el);

      return Array.isArray(w) && w.length > 0 && w.length <= 100 && w.every((x) => Number.isInteger(x) && x > 0 && x <= 10000) ? w : null;
    },
  },
  ...formatAttributes(),
});

const FormatCell = TableCell.extend({
  addAttributes() {
    // SAFETY: this.parent()는 기본 속성 맵(이름 → { default, parseHTML, … })이고 Parent는 그중 쓰는 부분만 옮긴 모양이다.
    return cellAttributes(this.parent?.() as Parent | undefined);
  },
});

const FormatHeader = TableHeader.extend({
  addAttributes() {
    // SAFETY: 위와 같다.
    return cellAttributes(this.parent?.() as Parent | undefined);
  },
});

// 허용 서식: 제목·목록·아래/위첨자·표(A-19). 나머지 StarterKit 기능은 끈다(서버도 거부).
const EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    bold: false, italic: false, strike: false, code: false, codeBlock: false, blockquote: false,
    horizontalRule: false, link: false, underline: false,
  }),
  Subscript,
  Superscript,
  TableKit.configure({ table: { resizable: false }, tableCell: false, tableHeader: false }),
  FormatCell,
  FormatHeader,
  Mention,
];

// 서식 버튼 아이콘(듀오톤: 주요 형태는 진하게, 본문 줄은 같은 색을 옅게). 이름은 aria-label·title로 둔다.
const svg = (children: ReactNode) => <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">{children}</svg>;

const outline = (d: string) => <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;
const line = (y: number, x = 10) => <rect x={x} y={y - 1.25} width={21 - x} height="2.5" rx="1.25" opacity=".35" />;

const ICONS = {
  소제목: svg(<><text x="12" y="16.5" textAnchor="middle" fontSize="18" fontWeight="700">H</text>{line(20.5, 4)}</>),
  "글머리 목록": svg(<><circle cx="5" cy="6" r="1.8" /><circle cx="5" cy="12" r="1.8" /><circle cx="5" cy="18" r="1.8" />{line(6)}{line(12)}{line(18)}</>),
  "번호 목록": svg(<>{[6, 12, 18].map((y, i) => <text key={y} x="0.5" y={y + 3} fontSize="8.5" fontWeight="700">{i + 1}.</text>)}{line(6)}{line(12)}{line(18)}</>),
  아래첨자: svg(<><text x="1" y="16" fontSize="19" fontWeight="600">x</text><text x="13.5" y="22.5" fontSize="10" fontWeight="700">2</text></>),
  위첨자: svg(<><text x="1" y="21" fontSize="19" fontWeight="600">x</text><text x="13.5" y="10" fontSize="10" fontWeight="700">2</text></>),
  "표 삽입": svg(<><rect x="3" y="4" width="18" height="5" opacity=".35" /><path d="M3 4h18v16H3zM3 9h18M3 14.5h18M9 4v16M15 4v16" fill="none" stroke="currentColor" strokeWidth="1.6" /></>),
  "행 추가": svg(<><rect x="3" y="3" width="18" height="10" opacity=".35" />{outline("M3 3h18v10H3zM3 8h18M9 3v10M15 3v10M12 16v6M9 19h6")}</>),
  "열 추가": svg(<><rect x="3" y="3" width="10" height="18" opacity=".35" />{outline("M3 3h10v18H3zM3 9h10M3 15h10M8 3v18M19 9v6M16 12h6")}</>),
  "행 삭제": svg(<><rect x="3" y="3" width="18" height="10" opacity=".35" />{outline("M3 3h18v10H3zM3 8h18M9 3v10M15 3v10M9 19h6")}</>),
  "열 삭제": svg(<><rect x="3" y="3" width="10" height="18" opacity=".35" />{outline("M3 3h10v18H3zM3 9h10M3 15h10M8 3v18M16 12h6")}</>),
  "표 삭제": svg(<><rect x="2.5" y="2.5" width="13" height="13" opacity=".35" />{outline("M2.5 2.5h13v13h-13zM2.5 9h13M9 2.5v13M16 16l5 5M21 16l-5 5")}</>),
  "셀 병합": svg(<><rect x="3" y="5" width="18" height="14" opacity=".35" />{outline("M3 5h18v14H3zM5.5 12h5M8 9.5l2.5 2.5L8 14.5M18.5 12h-5M16 9.5L13.5 12l2.5 2.5")}</>),
  "병합 풀기": svg(<><rect x="3" y="5" width="18" height="14" opacity=".35" />{outline("M3 5h18v14H3zM12 5v14M10 12H5.5M7.5 9.5L5 12l2.5 2.5M14 12h4.5M16.5 9.5L19 12l-2.5 2.5")}</>),
  "배합표 불러오기": svg(<><rect x="3" y="10" width="18" height="11" opacity=".35" />{outline("M3 10h18v11H3zM3 15.5h18M9 10v11M12 2.5v8M8.5 7L12 10.5 15.5 7")}</>),
  "표 위로 옮기기": svg(<><rect x="3" y="11" width="18" height="10" opacity=".35" />{outline("M3 11h18v10H3zM3 16h18M9 11v10M12 9V3M8.5 6.5L12 3l3.5 3.5")}</>),
  "표 아래로 옮기기": svg(<><rect x="3" y="3" width="18" height="10" opacity=".35" />{outline("M3 3h18v10H3zM3 8h18M9 3v10M12 15v6M8.5 17.5L12 21l3.5-3.5")}</>),
  "표 옮기기": svg(<><rect x="2" y="2" width="20" height="20" rx="3" opacity=".2" />{[8, 16].flatMap((x) => [6.5, 12, 17.5].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.9" />))}</>),
  "서식 지우기": svg(<><path d="M3.4 15.8 9 10.2l5 5L9.2 20H5.6z" opacity=".35" />{outline("M14.6 3.4a1.5 1.5 0 0 1 2.1 0l3.9 3.9a1.5 1.5 0 0 1 0 2.1L10 20H5.6l-2.2-2.2a1.5 1.5 0 0 1 0-2.1zM13 20h8")}</>),
};

type ToolName = keyof typeof ICONS;

/** 아이콘 도구 버튼. 툴팁은 hover·키보드 포커스에서 보이고 Esc로 닫힌다(IconButton과 같은 방식). 누를 때 편집기 선택을 지키려고 onMouseDown을 받는다. */
/** 도구 묶음의 첫 버튼(A-204): 앞에 세로 구분선. [배합표 불러오기] | [소제목] | [글머리·번호] | [아래·위첨자] | [표] */
const GROUP_START = new Set<string>(["소제목", "글머리 목록", "아래첨자", "표 삽입"]);

function Tool({ label, onClick, onMouseDown, pressed, disabled }: { label: ToolName; onClick: () => void; onMouseDown: (e: { preventDefault: () => void }) => void; pressed?: boolean; disabled?: boolean }) {
  const tip = useId();
  const [quiet, setQuiet] = useState(false);

  return (
    <button type="button" className="tool" data-group-start={GROUP_START.has(label) || undefined} aria-label={label} aria-describedby={tip} aria-pressed={pressed} disabled={disabled} onMouseDown={onMouseDown} onClick={onClick}
      onKeyDown={(e) => { if (e.key === "Escape") setQuiet(true); }} onFocus={() => setQuiet(false)} onMouseLeave={() => setQuiet(false)}>
      {ICONS[label]}
      <span role="tooltip" id={tip} className={quiet ? "tooltip quiet" : "tooltip"}>{label}</span>
    </button>
  );
}

export function RichBody(props: {
  value: DocNode;
  onChange: (doc: DocNode) => void;
  onComposing?: (composing: boolean) => void;
  editable?: boolean;
  cursorRef?: MutableRefObject<number | null>; // 커서가 있는 최상위 블록의 다음 번호(발췌를 넣을 자리). 커서를 둔 적이 없으면 그대로
  onImportTable?: () => void; // 있으면 도구 모음 맨 앞에 `배합표 불러오기` 아이콘을 둔다(보고서 카드만)
  importDisabled?: boolean;
}) {
  const emitted = useRef(JSON.stringify(props.value)); // 편집기가 마지막으로 내보낸 값
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<{ name: CellFormatName; value: string } | null>(null);
  const pendRef = useRef(pending);
  const keyRef = useRef(false); // 직전 변경이 키 입력에서 왔는지
  const [hoverTable, setHoverTable] = useState<number | null>(null); // 마우스를 올린 표의 최상위 번호
  const [drag, setDrag] = useState<{ from: number; gap: number | null; y: number } | null>(null); // 표 끌기: 놓을 틈 번호와 안내선 높이
  const wrapRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null); // 붙여넣기 해석이 끝난 뒤 넣을 편집기

  const editor = useEditor({
    extensions: EXTENSIONS,
    shouldRerenderOnTransaction: true, // 서식 버튼의 눌림 상태 갱신
    content: props.value,
    editable: props.editable ?? true,
    onSelectionUpdate: ({ editor }) => {
      if (props.cursorRef) props.cursorRef.current = editor.state.selection.$from.index(0) + 1;
    },
    onUpdate: ({ editor }) => {
      setNotice(""); // 다음 편집·되돌리기 때 안내를 지운다(병합 직후의 안내는 병합 뒤에 다시 설정된다)
      // SAFETY: getJSON()은 ProseMirror 문서 JSON(type·attrs·content·text·marks)을 내보내고 DocNode가 그 구조를 옮긴 것이다.
      const doc = editor.getJSON() as DocNode;
      emitted.current = JSON.stringify(doc);
      props.onChange(doc);
    },
    editorProps: {
      attributes: { "aria-label": "본문", role: "textbox", "aria-multiline": "true", class: "rich-body" },
      // 앱 주소 하나를 붙여 넣으면 링크 멘션 칩(FR-035, D-89). 해석에 실패하면 주소를 글자로 둔다
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData("text/plain").trim() ?? "";

        if (!MENTION_URL.test(text)) return false;

        const at = view.state.selection.from;

        resolveMention(text).then(
          (attrs) => editorRef.current?.chain().insertContentAt(at, [{ type: "mention", attrs }, { type: "text", text: " " }]).run(),
          (e) => {
            editorRef.current?.chain().insertContentAt(at, text).run();
            setNotice(e instanceof ApiError && e.code === "NOT_SUBMITTED" ? e.message : "열 수 없는 주소예요.");
          },
        );

        return true;
      },
      handleDOMEvents: {
        compositionstart: () => {
          props.onComposing?.(true);

          return false;
        },
        compositionend: () => {
          props.onComposing?.(false);

          return false;
        },
      },
    },
  });

  // 복구·서버 최신본 열기처럼 바깥에서 값이 바뀔 때만 편집기에 반영한다.
  // 내가 방금 내보낸 값이 늦게 돌아온 경우는 무시해야 입력 중인 글자가 사라지지 않는다.
  useEffect(() => {
    const incoming = JSON.stringify(props.value);

    if (editor && incoming !== emitted.current) {
      emitted.current = incoming;
      editor.commands.setContent(props.value, { emitUpdate: false });
      // setContent는 문서 전체를 선택한 채 두어, 바로 이어 치는 글자가 본문 전체를 대체한다. 끝에 커서를 둔다
      editor.commands.command(({ tr }) => {
        tr.setSelection(Selection.atEnd(tr.doc));

        return true;
      });
    }
  }, [editor, props.value]);

  editorRef.current = editor;

  if (!editor) return null;
  // 마우스로 서식 버튼을 눌러도 편집기의 커서·선택을 잃지 않게 한다(키보드 사용자는 Tab으로 버튼에 도달).
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();
  const run = (fn: () => boolean) => () => { fn(); };
  const inTable = editor.isActive("table");

  // 선택한 칸(범위면 전부, 아니면 커서 칸)
  const selectedCells = () => {
    const { selection } = editor.state;
    const cells: { attrs: Node["attrs"]; pos: number }[] = [];

    if (selection instanceof CellSelection) selection.forEachCell((node, pos) => cells.push({ attrs: node.attrs, pos }));
    else {
      const $cell = cellAround(selection.$from);

      if ($cell?.nodeAfter) cells.push({ attrs: $cell.nodeAfter.attrs, pos: $cell.pos });
    }

    return cells;
  };

  // 선택 칸들의 서식 값(서로 다르면 빈 선택)
  const currentValue = (name: CellFormatName) => {
    const values = new Set(selectedCells().map((c) => c.attrs[name] ?? ""));

    return values.size === 1 ? String([...values][0]) : "";
  };

  // 범위의 모든 칸에 한 편집 단계로 적용한다(기본 setCellAttribute는 첫 칸 값이 같으면 범위 전체를 건너뛴다).
  const applyFormat = (changes: Partial<Record<CellFormatName, string | number | null>>, refocus = true) => {
    const tr = editor.state.tr;

    for (const { attrs, pos } of selectedCells()) tr.setNodeMarkup(pos, null, { ...attrs, ...changes });

    editor.view.dispatch(tr);
    setNotice("");

    if (refocus) editor.commands.focus();
  };

  // 키보드로 고르는 중인 값(↑↓는 고르기만, Enter·칸을 떠날 때 한 번 적용, Esc는 취소). 마우스로 고르면 바로 적용한다.
  const setPend = (p: { name: CellFormatName; value: string } | null) => { pendRef.current = p; setPending(p); };
  const toValue = (name: CellFormatName, v: string) => (v === "" ? null : name === "bw" ? Number(v) : v);

  const commitPending = (refocus: boolean) => {
    const p = pendRef.current;

    keyRef.current = false;
    setPend(null);

    if (p) applyFormat({ [p.name]: toValue(p.name, p.value) }, refocus);
  };

  const onSelectKey = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitPending(true);
    } else if (e.key === "Escape") {
      keyRef.current = false;
      setPend(null);
    } else if (e.key !== "Tab") keyRef.current = true;
  };

  // 엑셀 방식 병합: 왼쪽 위 칸의 내용만 남긴다(기본 mergeCells는 내용을 이어 붙인다). 한 번 dispatch라 Ctrl+Z 한 번에 돌아간다.
  const mergeKeepingTopLeft = () => {
    const { state } = editor;
    const sel = state.selection;

    if (!(sel instanceof CellSelection)) return;

    const rect = selectedRect(state);
    const topLeftPos = rect.map.map[rect.top * rect.map.width + rect.left] + rect.tableStart;
    const topLeft = state.doc.nodeAt(topLeftPos);

    if (!topLeft) return;

    let dropped = false;

    sel.forEachCell((node, pos) => { if (pos !== topLeftPos && node.textContent.trim()) dropped = true; });

    const merged = mergeCells(state, (tr) => {
      const cell = tr.doc.nodeAt(topLeftPos);

      if (cell) tr.replaceWith(topLeftPos + 1, topLeftPos + 1 + cell.content.size, topLeft.content);

      editor.view.dispatch(tr);
    });

    setNotice(merged && dropped ? "왼쪽 위 칸의 값만 남겼어요. 되돌리려면 Ctrl+Z." : "");
    editor.commands.focus();
  };

  const split = () => {
    splitCell(editor.state, editor.view.dispatch);

    setNotice("");
    editor.commands.focus();
  };

  // 표 안에서는 Tab이 칸 이동에 쓰여 도구 모음에 닿을 수 없다: Alt+F10 = 도구 모음, 도구 모음에서 Esc = 편집기
  const wrapKeys = (e: KeyboardEvent) => {
    if (drag && e.key === "Escape") {
      e.preventDefault();
      setDrag(null); // 표 끌기 취소

      return;
    }

    if (e.altKey && e.key === "F10") {
      e.preventDefault();
      toolbarRef.current?.querySelector<HTMLElement>("button:not(:disabled), select")?.focus();
    } else if (e.key === "Escape" && e.target instanceof HTMLElement && toolbarRef.current?.contains(e.target)) {
      e.preventDefault();
      editor.commands.focus();
    }
  };

  // 최상위 표 하나를 틈 번호 gap(0..블록 수) 앞으로 옮긴다. 한 번의 편집이라 Ctrl+Z 한 번에 돌아간다.
  const moveTable = (from: number, gap: number) => {
    const { doc } = editor.state;
    const node = doc.child(from);

    if (node.type.name !== "table" || gap === from || gap === from + 1) return;

    let fromPos = 0;
    let gapPos = 0;

    doc.forEach((_child, offset, i) => {
      if (i === from) fromPos = offset;

      if (i === gap) gapPos = offset;
    });

    if (gap === doc.childCount) gapPos = doc.content.size;

    const tr = editor.state.tr.delete(fromPos, fromPos + node.nodeSize);
    const at = gap > from ? gapPos - node.nodeSize : gapPos;

    tr.insert(at, node).setSelection(Selection.near(tr.doc.resolve(at + 1)));
    editor.view.dispatch(tr);
  };

  // 커서가 있는 표의 최상위 번호(목록 안 표처럼 최상위가 아니면 null)
  const { $from } = editor.state.selection;
  const tableDepth = inTable ? [...Array($from.depth + 1).keys()].find((d) => $from.node(d).type.name === "table") : undefined;
  const tableIdx = tableDepth === 1 ? $from.index(0) : null;
  const gripIdx = drag ? drag.from : hoverTable ?? tableIdx;
  const editable = props.editable ?? true;
  const gripDom = editable && gripIdx !== null && editor.state.doc.maybeChild(gripIdx)?.type.name === "table" ? blockDom(gripIdx) : null;

  function blockDom(i: number) {
    let pos = 0;

    editor.state.doc.forEach((_c, offset, idx) => { if (idx === i) pos = offset; });
    const dom = editor.view.nodeDOM(pos);

    return dom instanceof HTMLElement ? dom : null;
  }

  // 화면 좌표 → 감싼 상자 안 위치. 칸 배율(CSS zoom)이 걸리면 화면 픽셀을 배율로 나눠야 absolute 위치가 맞는다
  const rel = (r: DOMRect) => {
    const el = wrapRef.current;
    const w = el?.getBoundingClientRect();
    const scale = el && w && el.offsetWidth ? w.width / el.offsetWidth : 1;

    return { top: (r.top - (w?.top ?? 0)) / scale, left: (r.left - (w?.left ?? 0)) / scale };
  };

  // 손잡이를 끌면 가장 가까운 블록 사이 틈에 안내선을 보이고, 놓을 때 옮긴다(마우스·터치 공통).
  const gapAt = (clientY: number) => {
    const count = editor.state.doc.childCount;

    for (let i = 0; i < count; i++) {
      const r = blockDom(i)?.getBoundingClientRect();

      if (r && clientY < r.top + r.height / 2) return { gap: i, y: r.top };
    }

    const last = blockDom(count - 1)?.getBoundingClientRect();

    return { gap: count, y: last?.bottom ?? 0 };
  };

  const dragProps = (from: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ from, gap: null, y: 0 });
    },
    onPointerMove: (e: React.PointerEvent) => { if (drag) setDrag({ from, ...gapAt(e.clientY) }); },
    onPointerUp: () => {
      if (drag?.gap != null) moveTable(from, drag.gap);

      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
    onLostPointerCapture: () => setDrag(null), // 끄는 중 손잡이가 사라지거나 고정이 풀리면 끌기를 끝낸다(pointerup 뒤에도 오지만 이미 처리됨)
  });

  // 표 위에 올리면 그 표의 번호를 기억한다(표 밖 편집기 영역이면 지운다)
  const hover = (e: React.MouseEvent) => {
    if (drag || !(e.target instanceof HTMLElement) || e.target.closest(".table-grip")) return;

    const table = e.target.closest("table");
    const idx = table ? editor.state.doc.resolve(editor.view.posAtDOM(table, 0)).index(0) : null;

    setHoverTable(idx);
  };

  const tools: [ToolName, () => void, boolean?][] = [
    ["소제목", run(() => editor.chain().focus().toggleHeading({ level: 2 }).run()), editor.isActive("heading")],
    ["글머리 목록", run(() => editor.chain().focus().toggleBulletList().run()), editor.isActive("bulletList")],
    ["번호 목록", run(() => editor.chain().focus().toggleOrderedList().run()), editor.isActive("orderedList")],
    ["아래첨자", run(() => editor.chain().focus().toggleSubscript().run()), editor.isActive("subscript")],
    ["위첨자", run(() => editor.chain().focus().toggleSuperscript().run()), editor.isActive("superscript")],
    ["표 삽입", run(() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())],
  ];

  const tableTools: [ToolName, () => void][] = [
    ["행 추가", run(() => editor.chain().focus().addRowAfter().run())],
    ["열 추가", run(() => editor.chain().focus().addColumnAfter().run())],
    ["행 삭제", run(() => editor.chain().focus().deleteRow().run())],
    ["열 삭제", run(() => editor.chain().focus().deleteColumn().run())],
    ["표 삭제", run(() => editor.chain().focus().deleteTable().run())],
  ];

  const gripRect = gripDom ? rel(gripDom.getBoundingClientRect()) : null;
  const wrapWidth = wrapRef.current?.clientWidth ?? 0;

  return (
    <div className="rich-body-wrap" onKeyDown={wrapKeys} ref={wrapRef} onMouseMove={hover} onMouseLeave={() => setHoverTable(null)}>
      {editable && (
        <div role="toolbar" aria-label="본문 서식" aria-keyshortcuts="Alt+F10" className="rich-toolbar" ref={toolbarRef}>
          {props.onImportTable && <Tool label="배합표 불러오기" onMouseDown={keepFocus} onClick={props.onImportTable} disabled={props.importDisabled} />}
          {tools.map(([label, onClick, pressed]) => <Tool key={label} label={label} onMouseDown={keepFocus} onClick={onClick} pressed={pressed} />)}
          {inTable && tableTools.map(([label, onClick]) => <Tool key={label} label={label} onMouseDown={keepFocus} onClick={onClick} />)}
          {inTable && <Tool label="표 위로 옮기기" onMouseDown={keepFocus} onClick={() => tableIdx !== null && moveTable(tableIdx, tableIdx - 1)} disabled={tableIdx === null || tableIdx === 0} />}
          {inTable && <Tool label="표 아래로 옮기기" onMouseDown={keepFocus} onClick={() => tableIdx !== null && moveTable(tableIdx, tableIdx + 2)} disabled={tableIdx === null || tableIdx >= editor.state.doc.childCount - 1} />}
          {inTable && (
            <>
              <Tool label="셀 병합" onMouseDown={keepFocus} onClick={mergeKeepingTopLeft} disabled={!mergeCells(editor.state)} />
              <Tool label="병합 풀기" onMouseDown={keepFocus} onClick={split} disabled={!splitCell(editor.state)} />
              {CELL_FORMAT_NAMES.map((name) => (
                <label key={name} className="tool-select">{CELL_FORMATS[name].label}{" "}
                  <select
                    value={pending?.name === name ? pending.value : currentValue(name)}
                    onMouseDown={() => { keyRef.current = false; }}
                    onKeyDown={onSelectKey}
                    onBlur={() => commitPending(false)}
                    onChange={(e) => {
                      if (keyRef.current) setPend({ name, value: e.target.value });
                      else applyFormat({ [name]: toValue(name, e.target.value) });
                    }}
                  >
                    <option value="">{CELL_FORMATS[name].none}</option>
                    {CELL_FORMATS[name].options.map(([v, text]) => <option key={v} value={String(v)}>{text}</option>)}
                  </select>
                </label>
              ))}
              <Tool label="서식 지우기" onMouseDown={keepFocus} onClick={() => applyFormat({ bg: null, size: null, bw: null, bc: null })} />
            </>
          )}
          <span aria-live="polite" className="tool-status">{notice}</span>
        </div>
      )}
      <EditorContent editor={editor} />
      {gripRect && gripIdx !== null && (
        <button type="button" tabIndex={-1} aria-label="표 옮기기" className="table-grip" style={{ top: gripRect.top, left: gripRect.left - 24 }} {...dragProps(gripIdx)}>
          {ICONS["표 옮기기"]}
          <span role="tooltip" className="tooltip">표 옮기기</span>
        </button>
      )}
      {drag?.gap != null && <div className="table-drop-line" style={{ top: rel(new DOMRect(0, drag.y, 0, 0)).top, width: wrapWidth }} />}
    </div>
  );
}
