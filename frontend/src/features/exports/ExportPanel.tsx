import { useEffect, useRef, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { banner, showError, snackbar } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { LauncherIcon } from "../home/icons";
import { IconButton } from "../nav/IconButton";

type ExportJob = { id: string; status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED"; complete?: boolean; error_code: string };

const FAIL = new Map(Object.entries({ PERMISSION_REVOKED: "권한이 회수되어 만들지 못했습니다." }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 노트·프로젝트 내보내기: 아이콘 버튼 → 창 → 저장 → 자동 내려받기. 원본 첨부는 항상 담는다(A-118). */
export function ExportPanel({ scopeType, scopeId }: { scopeType: "NOTE" | "PROJECT"; scopeId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const run = useRef(0); // 창을 닫거나 새로 저장하면 올라가서 묵은 확인 반복이 멈춘다
  const [history, setHistory] = useState(false);
  const downOnBackdrop = useRef(false); // 안에서 눌러 끌어 밖에서 놓는 것은 닫지 않는다

  useEffect(() => () => { run.current += 1; }, []); // 창이 열린 채 화면을 떠나도 확인을 멈춘다

  async function save() {
    const mine = ++run.current;

    try {
      const { id } = await api.post<{ id: string }>("/exports", {
        scope_type: scopeType, scope_id: scopeId, include_attachments: true, include_history: history,
      }, newRequestKey());

      if (run.current !== mine) return;

      let job = await api.get<ExportJob>(`/exports/${id}`);

      while (run.current === mine && (job.status === "QUEUED" || job.status === "RUNNING")) {
        await sleep(1000);

        if (run.current !== mine) return;

        job = await api.get<ExportJob>(`/exports/${id}`);
      }

      if (run.current !== mine) return;

      dialog.current?.close();

      if (job.status === "FAILED") return banner(FAIL.get(job.error_code) ?? "내보내기를 만들지 못했습니다.");

      const a = document.createElement("a");
      a.href = `/api/v1/exports/${id}/download`;
      a.download = "";
      a.click();
      snackbar(job.complete === false ? "저장되었습니다. 일부 항목은 빠졌습니다." : "저장되었습니다");
    } catch (e) {
      if (run.current !== mine) return;

      dialog.current?.close();
      // 창에는 고칠 입력이 없으므로 입력 오류도 배너로 보낸다
      const text = showError(e);

      if (text) banner(text);
    }
  }

  return (
    <>
      <IconButton label="내려받기" icon={<LauncherIcon id="download" />} popup="dialog" onClick={() => { setHistory(false); dialog.current?.showModal(); }} />
      <dialog ref={dialog} className="modal" aria-label="내려받기" onClose={() => { run.current += 1; }} onMouseDown={(e) => { downOnBackdrop.current = e.target === dialog.current; }} onClick={(e) => { if (downOnBackdrop.current && e.target === dialog.current) dialog.current?.close(); }}>
        <div className="modal-body">
          <label><input type="checkbox" autoFocus checked={history} onChange={(e) => setHistory(e.target.checked)} /> 모든 개정본을 함께</label>
        </div>
        <div className="modal-foot">
          <button onClick={() => dialog.current?.close()}>취소</button>
          <LoadingButton className="primary" onClick={save}>저장</LoadingButton>
        </div>
      </dialog>
    </>
  );
}
