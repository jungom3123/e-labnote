import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { TableKit } from "@tiptap/extension-table";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef } from "react";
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

export function RichBody(props: {
  value: DocNode;
  onChange: (doc: DocNode) => void;
  onComposing?: (composing: boolean) => void;
  editable?: boolean;
}) {
  const emitted = useRef(JSON.stringify(props.value)); // 편집기가 마지막으로 내보낸 값

  const editor = useEditor({
    extensions: EXTENSIONS,
    shouldRerenderOnTransaction: true, // 서식 버튼의 눌림 상태 갱신
    content: props.value,
    editable: props.editable ?? true,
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
    }
  }, [editor, props.value]);

  if (!editor) return null;
  // 마우스로 서식 버튼을 눌러도 편집기의 커서·선택을 잃지 않게 한다(키보드 사용자는 Tab으로 버튼에 도달).
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();
  const run = (fn: () => boolean) => () => { fn(); };
  const inTable = editor.isActive("table");

  const tools: [string, () => void, boolean?][] = [
    ["제목", run(() => editor.chain().focus().toggleHeading({ level: 2 }).run()), editor.isActive("heading")],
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
            <button key={label} type="button" onMouseDown={keepFocus} onClick={onClick} aria-pressed={pressed ?? undefined}>{label}</button>
          ))}
          {inTable && tableTools.map(([label, onClick]) => <button key={label} type="button" onMouseDown={keepFocus} onClick={onClick}>{label}</button>)}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
