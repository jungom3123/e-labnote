import { ChangeEvent, DragEvent, useRef, useState } from "react";
import { ApiError } from "../../api/client";
import { showError } from "./feedback";
import { LoadingButton } from "./LoadingButton";

/** 파일 놓는 자리(A-163). 놓거나 고른 파일을 차례로 upload에 넘긴다(동시에 보내지 않는다). 실패한 파일만 안내 자리에 `이름: 오류 글`로 줄마다 알린다. */
export function Dropzone({ id, accept, busy, disabled, describedBy, upload }: {
  id: string; // 숨긴 파일 입력의 id. 바깥의 <label htmlFor>가 이 id를 가리킨다
  accept: string;
  busy: boolean;
  disabled?: boolean;
  describedBy?: string; // 형식·크기를 말하는 `i` 툴팁의 id
  upload: (file: File) => Promise<void>; // 실패하면 던진다
}) {
  const input = useRef<HTMLInputElement>(null);
  const [running, setRunning] = useState(false);
  const [over, setOver] = useState(false);
  const [msg, setMsg] = useState("");
  const off = disabled || busy || running;

  async function run(files: File[]) {
    if (off || files.length === 0) return;

    const failed: string[] = [];

    setRunning(true); setMsg("");

    for (const f of files) {
      try {
        await upload(f);
      } catch (err) {
        failed.push(`${f.name}: ${showError(err) || (err instanceof ApiError ? err.message : "올리지 못했어요.")}`);
      }
    }

    setMsg(failed.join("\n")); setRunning(false);
  }

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  function enter(e: DragEvent) {
    if (off || !hasFiles(e)) return;
    e.preventDefault(); setOver(true);
  }

  function drop(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault(); setOver(false);
    run(Array.from(e.dataTransfer.files));
  }

  function pick(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);

    e.target.value = "";
    run(files);
  }

  return (
    <>
      <div className="dropzone" data-dropzone="" aria-busy={running || busy || undefined} data-disabled={disabled ? "" : undefined} data-file-over={over ? "" : undefined}
        onDragEnter={enter} onDragOver={enter} onDragLeave={(e) => { if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false); }} onDrop={drop}>
        {over ? <span>여기에 놓으세요.</span> : (
          <>
            <span>파일을 끌어다 놓거나</span>
            <LoadingButton className="text" busy={running || busy} disabled={disabled} onClick={() => input.current?.click()}>찾아보기</LoadingButton>
          </>
        )}
        <input ref={input} id={id} className="sr-only" type="file" multiple tabIndex={-1} accept={accept} disabled={off} aria-describedby={[describedBy, `${id}-msg`].filter(Boolean).join(" ")} onChange={pick} />
      </div>
      <p className="field-msg" id={`${id}-msg`} aria-live="polite">{msg}</p>
    </>
  );
}
