import { useEffect, useRef, useState } from "react";
import { getTableById, type Row, type TableSummary } from "../formulation-table/api";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { showError } from "../feedback/feedback";
import { Wizard } from "../feedback/Wizard";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";
import { doomed, type Experiment, included } from "./api";

const label = (t: TableSummary) => [t.code, t.name, t.role].filter(Boolean).join(" · ");

/** 배합 선택 창: 배합표를 고르고 넣을 배합을 체크한다. 체크 상태는 창 전체의 배합 id 집합 하나다. */
export function FormulationSelectDialog({ exp, tables, onSave, onClose }: {
  exp: Experiment;
  tables: TableSummary[] | null; // null = 배합표 목록이 아직 안 옴
  onSave: (ids: string[]) => Promise<string | null>; // null = 성공 또는 창 밖에서 알린 실패, 글 = 창 안에 보일 입력 오류
  onClose: () => void;
}) {
  const start = useRef(included(exp)).current;
  const [picked, setTableId] = useState("");
  const tableId = picked || (tables?.[0]?.id ?? ""); // 배합표 목록이 창보다 늦게 와도 첫 표를 고른다
  const [rows, setRows] = useState<Row[] | null>(null); // null = 이 배합표의 배합을 아직 못 받음
  const [checked, setChecked] = useState(() => new Set(start));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ask, setAsk] = useState<string[] | null>(null); // 확인이 필요한 지워질 행 번호

  useEffect(() => {
    if (!tableId) return;

    setRows(null);

    let stale = false; // 배합표를 빨리 바꿀 때 늦게 온 응답은 버린다

    getTableById(tableId).then(
      (t) => { if (!stale) setRows(t.rows); },
      (x) => { if (!stale) { setRows([]); showError(x); } },
    );

    return () => { stale = true; };
  }, [tableId]);

  const ids = [...checked];
  const changed = checked.size !== start.length || start.some((id) => !checked.has(id));

  function toggle(id: string, on: boolean) {
    setChecked((cur) => {
      const next = new Set(cur);

      if (on) next.add(id);
      else next.delete(id);

      return next;
    });
  }

  async function save() {
    setBusy(true);

    try {
      const msg = await onSave(ids);

      if (msg === null) onClose();
      else setErr(msg);
    } finally {
      setBusy(false);
    }
  }

  function press() {
    setErr("");
    const withResults = doomed(exp, ids).filter((r) => r.has_results).map((r) => `No.${r.run_no}`);

    if (withResults.length > 0) setAsk(withResults);
    else void save();
  }

  const body = !tables ? <Skeleton><SkeletonLines rows={3} /></Skeleton> : tables.length === 0 ? <p role="status">배합표가 없어요.</p> : (
    <>
      <label>배합표
        <select value={tableId} onChange={(e) => setTableId(e.target.value)}>
          {tables.map((t) => <option key={t.id} value={t.id}>{label(t)}</option>)}
        </select>
      </label>
      {!rows ? <Skeleton><SkeletonLines rows={3} /></Skeleton> : rows.length === 0 ? <p role="status">배합이 없어요.</p> : (
        <ul className="check-list" aria-label="배합 목록">
          {rows.map((r) => (
            <li key={r.formulation_id}>
              <label className="check-label">
                <input type="checkbox" checked={checked.has(r.formulation_id)} disabled={r.version_id === null && !checked.has(r.formulation_id)}
                  onChange={(e) => toggle(r.formulation_id, e.target.checked)} />
                {r.code}{r.version_id === null && " (값 없음)"}
              </label>
              <span>{r.remark}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );

  return (
    <>
      <Wizard title="배합 선택" finishLabel="저장" busy={busy} steps={[{ name: "배합 선택", ready: changed, body }]}
        footNote={err && <p role="alert">{err}</p>} onFinish={press} onCancel={onClose} />
      {ask && (
        <ConfirmDialog title={`${ask.join(", ")} 행을 삭제할까요?`} detail={`${ask.join(", ")}의 결과값도 함께 지워져요.`} confirmLabel="삭제"
          onConfirm={save} onClose={() => setAsk(null)} />
      )}
    </>
  );
}
