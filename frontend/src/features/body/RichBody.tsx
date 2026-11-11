import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { Selection } from "@tiptap/pm/state";
import { TableKit } from "@tiptap/extension-table";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { MutableRefObject, ReactNode, useEffect, useRef } from "react";
import { DocNode } from "./doc";

// 허용 서식: 제목·목록·아래/위첨자·표(A-19). 나머지 StarterKit 기능은 끈다(서버도 거부).
const EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    bold: false, italic: false, strike: false, code: false, codeBlock: false, blockquote: false,
    horizontalRule: false, link: false, underline: false,
  }),
  Subscript,
  Superscript,
  TableKit.configure({ table: { resizable: false } }),
];

// 서식 버튼 아이콘(듀오톤: 주요 형태는 진하게, 본문 줄은 같은 색을 옅게). 이름은 aria-label·title로 둔다.
const svg = (children: ReactNode) => <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">{children}</svg>;

const line = (y: number, x = 10) => <rect x={x} y={y - 1.25} width={21 - x} height="2.5" rx="1.25" opacity=".35" />;

const ICONS = {
  소제목: svg(<><text x="12" y="16.5" textAnchor="middle" fontSize="18" fontWeight="700">H</text>{line(20.5, 4)}</>),
  "글머리 목록": svg(<><circle cx="5" cy="6" r="1.8" /><circle cx="5" cy="12" r="1.8" /><circle cx="5" cy="18" r="1.8" />{line(6)}{line(12)}{line(18)}</>),
  "번호 목록": svg(<>{[6, 12, 18].map((y, i) => <text key={y} x="0.5" y={y + 3} fontSize="8.5" fontWeight="700">{i + 1}.</text>)}{line(6)}{line(12)}{line(18)}</>),
  아래첨자: svg(<><text x="1" y="16" fontSize="19" fontWeight="600">x</text><text x="13.5" y="22.5" fontSize="10" fontWeight="700">2</text></>),
  위첨자: svg(<><text x="1" y="21" fontSize="19" fontWeight="600">x</text><text x="13.5" y="10" fontSize="10" fontWeight="700">2</text></>),
  "표 삽입": svg(<><rect x="3" y="4" width="18" height="5" opacity=".35" /><path d="M3 4h18v16H3zM3 9h18M3 14.5h18M9 4v16M15 4v16" fill="none" stroke="currentColor" strokeWidth="1.6" /></>),
};

export function RichBody(props: {
  value: DocNode;
  onChange: (doc: DocNode) => void;
  onComposing?: (composing: boolean) => void;
  editable?: boolean;
  cursorRef?: MutableRefObject<number | null>; // 커서가 있는 최상위 블록의 다음 번호(발췌를 넣을 자리). 커서를 둔 적이 없으면 그대로
}) {
  const emitted = useRef(JSON.stringify(props.value)); // 편집기가 마지막으로 내보낸 값

  const editor = useEditor({
    extensions: EXTENSIONS,
    shouldRerenderOnTransaction: true, // 서식 버튼의 눌림 상태 갱신
    content: props.value,
    editable: props.editable ?? true,
    onSelectionUpdate: ({ editor }) => {
      if (props.cursorRef) props.cursorRef.current = editor.state.selection.$from.index(0) + 1;
    },
    onUpdate: ({ editor }) => {
      // SAFETY: getJSON()은 ProseMirror 문서 JSON(type·attrs·content·text·marks)을 내보내고 DocNode가 그 구조를 옮긴 것이다.
      const doc = editor.getJSON() as DocNode;
      emitted.current = JSON.stringify(doc);
      props.onChange(doc);
    },
    editorProps: {
      attributes: { "aria-label": "본문", role: "textbox", "aria-multiline": "true", class: "rich-body" },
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

  if (!editor) return null;
  // 마우스로 서식 버튼을 눌러도 편집기의 커서·선택을 잃지 않게 한다(키보드 사용자는 Tab으로 버튼에 도달).
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();
  const run = (fn: () => boolean) => () => { fn(); };
  const inTable = editor.isActive("table");

  const tools: [keyof typeof ICONS, () => void, boolean?][] = [
    ["소제목", run(() => editor.chain().focus().toggleHeading({ level: 2 }).run()), editor.isActive("heading")],
    ["글머리 목록", run(() => editor.chain().focus().toggleBulletList().run()), editor.isActive("bulletList")],
    ["번호 목록", run(() => editor.chain().focus().toggleOrderedList().run()), editor.isActive("orderedList")],
    ["아래첨자", run(() => editor.chain().focus().toggleSubscript().run()), editor.isActive("subscript")],
    ["위첨자", run(() => editor.chain().focus().toggleSuperscript().run()), editor.isActive("superscript")],
    ["표 삽입", run(() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())],
  ];

  const tableTools: [string, () => void][] = [
    ["행 추가", run(() => editor.chain().focus().addRowAfter().run())],
    ["열 추가", run(() => editor.chain().focus().addColumnAfter().run())],
    ["행 삭제", run(() => editor.chain().focus().deleteRow().run())],
    ["열 삭제", run(() => editor.chain().focus().deleteColumn().run())],
    ["표 삭제", run(() => editor.chain().focus().deleteTable().run())],
  ];

  return (
    <div className="rich-body-wrap">
      {(props.editable ?? true) && (
        <div role="toolbar" aria-label="본문 서식" className="rich-toolbar">
          {tools.map(([label, onClick, pressed]) => (
            <button key={label} type="button" className="tool" aria-label={label} title={label} onMouseDown={keepFocus} onClick={onClick} aria-pressed={pressed ?? undefined}>{ICONS[label]}</button>
          ))}
          {inTable && tableTools.map(([label, onClick]) => <button key={label} type="button" onMouseDown={keepFocus} onClick={onClick}>{label}</button>)}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
