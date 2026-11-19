import { useEffect, useRef, useState } from "react";
import { ApiError, newRequestKey } from "../../api/client";
import { listTables, TableSummary } from "../formulation-table/api";
import {
  deleteRun, discardExperiment, Experiment, ExperimentSummary, getExperiment, LinkBody, linkFormulations, loadFrom, patchExperiment,
  putResultColumns, putSlots, saveCells, Slot, submitExperiment, Unresolved,
} from "./api";
import { AttachmentsArea } from "./AttachmentsArea";
import { ExperimentCombobox } from "./ExperimentCombobox";
import { FormulationEntry, slotName } from "./FormulationEntry";
import { FormulationPicker, Pick } from "./FormulationPicker";
import { ColumnsBody, ResultTable, SaveResult } from "./ResultTable";
import { DROP_EVENT, type DropDetail } from "../workspace/formulationDrag";
import { Hint } from "../nav/Hint";
import { useTab } from "../workspace/Workspace";
import { showError, isFieldError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";

type Field = "title" | "purpose" | "method" | "conclusion";

type Fields = Record<Field, string>;

type Confirm = "submit" | "discard" | "load" | null;

const pick4 = (e: Experiment): Fields => ({ title: e.title, purpose: e.purpose, method: e.method, conclusion: e.conclusion });
const filled = (e: Experiment, slotId: string) => e.runs.filter((r) => r.formulations[slotId]).length;
const msgOf = showError;

/** 실험 상세(SC-15). 쓰기 버튼은 만든 사람(Author)에게만 보이며 서버가 다시 검사한다. */
export function ExperimentDetailPage({ experimentId, userId, canWrite }: { experimentId: string; userId: string; canWrite: boolean }) {
  const [exp, setExp] = useState<Experiment | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "error" | "ok">("loading");
  const [fields, setFields] = useState<Fields>({ title: "", purpose: "", method: "", conclusion: "" });
  const [saveState, setSaveState] = useState("");
  const [err, setErr] = useState("");
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(0);
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [picked, setPicked] = useState<Pick[]>([]);
  const [linkMsg, setLinkMsg] = useState("");
  const [unresolved, setUnresolved] = useState<Unresolved[]>([]);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [source, setSource] = useState<ExperimentSummary | null>(null);
  const [loadKey, setLoadKey] = useState(0);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [delRun, setDelRun] = useState<string | null>(null);
  const expRef = useRef<Experiment | null>(null);
  const verRef = useRef(0);
  const savedRef = useRef<Fields>({ title: "", purpose: "", method: "", conclusion: "" });
  const chain = useRef<Promise<unknown>>(Promise.resolve()); // 쓰기는 앞 요청이 끝난 뒤 하나씩(row_version 하나로 직렬화)
  const seq = useRef(0);
  const tab = useTab();
  const formRef = useRef<HTMLElement>(null);
  const placeRef = useRef<(slot: Slot, ids: string[], runId?: string, runNo?: number, fromDrop?: boolean) => Promise<boolean>>(async () => false);

  const busyRef = useRef(0);

  expRef.current = exp;
  busyRef.current = busy;

  function apply(e: Experiment) {
    verRef.current = e.row_version;
    expRef.current = e; // 다음 쓰기가 렌더를 기다리지 않고 최신 칸 목록을 보게
    setExp(e);
  }

  function reset(e: Experiment) {
    apply(e);
    savedRef.current = pick4(e);
    setFields(pick4(e));
  }

  /** keepEdits: 저장 못 한 입력은 두고 서버 값(버전)만 새로 받는다(409 뒤). */
  function load(keepEdits = false) {
    const n = ++seq.current;
    const old = savedRef.current;
    setErr(""); setConflict(false); setSaveState("");

    return getExperiment(experimentId).then(
      (e) => {
        if (n !== seq.current) return;

        if (keepEdits) {
          apply(e);
          savedRef.current = pick4(e);
          setFields((cur) => {
            const srv = pick4(e);

            return { title: cur.title !== old.title ? cur.title : srv.title, purpose: cur.purpose !== old.purpose ? cur.purpose : srv.purpose,
              method: cur.method !== old.method ? cur.method : srv.method, conclusion: cur.conclusion !== old.conclusion ? cur.conclusion : srv.conclusion };
          });
        } else reset(e);

        setState("ok");
      },
      (x) => { if (n === seq.current) setState(x instanceof ApiError && x.status === 404 ? "missing" : "error"); },
    );
  }

  useEffect(() => { load(); }, [experimentId]);

  const writable = !!exp && canWrite && exp.owner.id === userId;

  useEffect(() => { if (exp) tab?.setTitle(exp.code); }, [exp?.code]);

  // 배합표 행 끌어다 놓기(T34): 집어 놓기와 같은 place()를 부른다
  useEffect(() => {
    const el = formRef.current;

    if (!el || !writable) return;

    const onDrop = (ev: Event) => {
      // SAFETY: DROP_EVENT는 startFormulationDrag만 CustomEvent<DropDetail>로 보내고, target은 놓을 자리 요소다.
      const { items, projectId, done } = (ev as CustomEvent<DropDetail>).detail;
      // SAFETY: 위와 같다.
      const d = (ev.target as Element).closest<HTMLElement>("[data-formulation-drop]")?.dataset;
      const e = expRef.current;
      const slot = e?.slots.find((x) => x.id === d?.slotId);

      if (!e || !slot || busyRef.current > 0) return done(false); // 버튼과 같은 잠금

      if (projectId !== e.project_id) {
        setLinkMsg("다른 프로젝트의 배합은 놓을 수 없습니다.");

        return done(false);
      }

      const run = d?.runId ? e.runs.find((r) => r.id === d.runId) : undefined;

      if (d?.runId && !run) return done(false);

      void placeRef.current(slot, items.map((i) => i.id), run?.id, run?.run_no, true).then(done);
    };

    el.addEventListener(DROP_EVENT, onDrop);

    return () => el.removeEventListener(DROP_EVENT, onDrop);
  }, [state, writable]);

  useEffect(() => {
    if (!exp || !writable) return;

    listTables(exp.project_id).then(setTables, () => setTables([]));
  }, [exp?.project_id, writable]);

  function fail(x: Error) {
    if (x instanceof ApiError && x.status === 409) {
      setConflict(true);
      setErr(`다른 창에서 먼저 고쳤거나 지금은 바꿀 수 없습니다. ${x.message}`);
    } else setErr(msgOf(x));
  }

  // quiet: 글 입력 칸의 blur 저장. 버튼을 잠그지 않아 바로 이어 누른 버튼이 줄 뒤에 서서 실행된다.
  function write<T>(fn: (ver: number) => Promise<T>, quiet = false): Promise<T | undefined> {
    if (!quiet) setBusy((b) => b + 1);
    setErr(""); setConflict(false);

    const p = chain.current.then(async () => {
      try {
        return await fn(verRef.current);
      } catch (x) {
        fail(x instanceof Error ? x : new Error("요청을 처리하지 못했습니다."));

        return undefined;
      } finally {
        if (!quiet) setBusy((b) => b - 1);
      }
    });

    chain.current = p;

    return p;
  }

  function saveField(f: Field) {
    const v = fields[f];

    if (!writable || v === savedRef.current[f]) return;

    setSaveState("저장 중…");
    write(async (ver) => {
      const r = await patchExperiment(experimentId, ver, { [f]: v }, newRequestKey());
      verRef.current = r.version;
      savedRef.current = { ...savedRef.current, [f]: v };
      setExp((e) => e && { ...e, [f]: v, row_version: r.version });
      setSaveState("저장됨");

      return true;
    }, true).then((ok) => { if (!ok) setSaveState(""); });
  }

  // build는 쓰기 차례가 왔을 때의 최신 칸 목록으로 본문을 만든다(연달아 이름을 고쳐도 앞 이름을 되돌리지 않게)
  const saveSlots = (build: (cur: Slot[]) => { id?: string; name: string }[], quiet = false) =>
    write((ver) => putSlots(experimentId, ver, build(expRef.current?.slots ?? []), newRequestKey()), quiet).then((e) => { if (e) apply(e); });

  // 본문은 쓰기 차례가 왔을 때의 최신 결과 표로 만든다(연달아 열을 더해도 앞 것을 잃지 않게)
  // SAFETY: 열 조작은 실험이 불러와진 화면에서만 호출된다(expRef는 그때 null이 아니다).
  const saveColumns = (build: (rt: Experiment["result_table"]) => ColumnsBody) =>
    write((ver) => putResultColumns(experimentId, ver, build((expRef.current as Experiment).result_table), newRequestKey())).then((e) => { if (e) apply(e); });

  /** 셀 하나 저장. 입력 오류(422)는 문구를 돌려줘 그 셀 옆에 보이고, 나머지 오류는 write가 맨 위 알림으로 보인다. */
  async function saveCell(runId: string, itemId: string, value: string | null): Promise<SaveResult> {
    setSaveState("저장 중…");

    const r = await write(async (ver) => {
      try {
        apply(await saveCells(experimentId, ver, [{ run_id: runId, item_id: itemId, value }], newRequestKey()));

        return "";
      } catch (x) {
        if (isFieldError(x)) return msgOf(x);

        throw x;
      }
    }, true);

    setSaveState(r === "" ? "저장됨" : "");

    return r === "" ? { ok: true } : { ok: false, msg: r };
  }

  function removeRun(id: string) {
    setDelRun(null);

    return write((ver) => deleteRun(experimentId, id, ver, newRequestKey())).then((e) => { if (e) apply(e); });
  }

  async function link(body: LinkBody, text: (placed: number) => string): Promise<Unresolved[] | null> {
    const before = expRef.current ? filled(expRef.current, body.slot_id) : 0;
    const r = await write((ver) => linkFormulations(experimentId, ver, body, newRequestKey()));

    if (!r) return null;

    apply(r.experiment);
    setUnresolved(r.unresolved);
    setLinkMsg(text(filled(r.experiment, body.slot_id) - before));

    return r.unresolved;
  }

  const place = async (slot: Slot, ids: string[], runId?: string, runNo?: number, fromDrop = false) => {
    const r = await link({ slot_id: slot.id, formulation_ids: ids, run_id: runId },
      (n) => (runId ? `No.${runNo}의 ${slotName(slot)} 칸에 놓았습니다.` : `${n}개를 ${slotName(slot)} 칸에 넣었습니다.`));

    if (r && !fromDrop) setPicked([]); // 끌어다 놓기는 집어 둔 선택을 건드리지 않는다

    return !!r;
  };

  placeRef.current = place;

  async function doSubmit() {
    setConfirm(null);
    const e = await write((ver) => submitExperiment(experimentId, ver, newRequestKey()));

    if (e) apply(e);
  }

  async function doDiscard() {
    setConfirm(null);

    const r = await write(() => discardExperiment(experimentId, reason.trim(), newRequestKey()).then(() => true));

    if (r) {
      tab?.close();
      location.hash = "#/catalog";
    }
  }

  async function doLoad() {
    if (!source) return;

    setConfirm(null);
    const r = await write((ver) => loadFrom(experimentId, ver, source.id, newRequestKey()));

    if (!r) return;

    reset(r.experiment);
    setNote(`${r.slots_kept ? "행이 있어 배합 칸은 그대로 두었습니다." : "목적·방법과 배합 칸 구성을 불러왔습니다."}${r.columns_kept ? " 결과 값이 있어 결과 열도 그대로 두었습니다." : ""}${r.columns_dropped?.length ? ` 사용 중지된 열은 빼고 가져왔습니다: ${r.columns_dropped.join(", ")}` : ""}`);
    setSource(null); setLoadKey((k) => k + 1);
  }

  if (state === "loading") return <main className="page"><p role="status">불러오는 중…</p></main>;

  if (state === "missing") return <main className="page"><p role="alert">찾을 수 없습니다.</p><a href="#/catalog">실험 목록</a></main>;

  if (state === "error" || !exp) return <main className="page"><p role="alert">실험을 불러오지 못했습니다.</p><button onClick={() => load()}>다시 불러오기</button></main>;

  const working = busy > 0;

  const draft = exp.status === "DRAFT";

  const text = (f: Field, label: string) => (
    <label data-step={label}>{label}
      <textarea rows={4} readOnly={!writable} value={fields[f]} maxLength={20000}
        onChange={(e) => setFields({ ...fields, [f]: e.target.value })} onBlur={() => saveField(f)} style={{ width: "100%" }} />
    </label>
  );

  return (
    <main className="page">
      <div className="page-head">
        <h1 data-coach="이 실험의 번호입니다.">[{exp.code}]</h1>
        {writable && (
          <div className="actions">
            {draft && <div className="group"><button type="button" className="danger" onClick={() => setConfirm("discard")}>초안 폐기</button></div>}
            <div className="group">
              <ExperimentCombobox key={loadKey} label="이전 실험에서 불러오기" excludeId={exp.id}
                onPick={(x) => { setSource(x); setConfirm(x ? "load" : (c) => (c === "load" ? null : c)); }} />
            </div>
            {draft && <div className="group"><button type="button" className="primary" data-coach="다 썼으면 제출합니다." aria-describedby="hint-exp-submit" onClick={() => setConfirm("submit")}>제출</button><Hint id="hint-exp-submit" text="제출하면 로그인한 모든 사람이 봅니다." /></div>}
          </div>
        )}
      </div>
      <label data-step="제목" data-coach="실험 제목을 씁니다.">제목
        <input readOnly={!writable} value={fields.title} maxLength={300} onChange={(e) => setFields({ ...fields, title: e.target.value })} onBlur={() => saveField("title")} />
      </label>
      <p>{exp.project_code} · 실험일 {exp.work_date ?? "—"} · 작성자 {exp.owner.display_name}</p>
      <p>{draft ? "초안 · 나만 볼 수 있습니다" : "제출됨 · 모두 볼 수 있습니다"}</p>
      <p role="status" aria-label="저장 상태">{saveState}</p>
      {err && (
        <p role="alert">{err} {conflict && <button type="button" onClick={() => load(true)}>다시 불러오기</button>}</p>
      )}

      {confirm === "submit" && (
        <div role="group" aria-label="제출 확인" className="notice warn">
          <p>제출하면 로그인한 모든 사람이 봅니다. 되돌릴 수 없습니다. 제출 뒤에도 계속 고칠 수 있습니다.</p>
          <LoadingButton type="button" className="primary" busy={working} onClick={doSubmit}>제출</LoadingButton>{" "}
          <button type="button" onClick={() => setConfirm(null)}>취소</button>
        </div>
      )}
      {confirm === "discard" && (
        <div role="group" aria-label="폐기 확인" className="notice danger field-row">
          <p>초안을 폐기하면 목록에서 사라집니다. 폐기 사유를 적어 주세요.</p>
          <label>폐기 사유 <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>{" "}
          <LoadingButton type="button" className="danger primary" busy={working} disabled={!reason.trim()} onClick={doDiscard}>폐기</LoadingButton>{" "}
          <button type="button" onClick={() => setConfirm(null)}>취소</button>
        </div>
      )}
      {confirm === "load" && source && (
        <div role="group" aria-label="불러오기 확인" className="notice warn">
          <p>목적·방법이 덮어써집니다. 배합은 다시 골라야 합니다.</p>
          <LoadingButton type="button" className="primary" busy={working} onClick={doLoad}>불러오기</LoadingButton>{" "}
          <button type="button" onClick={() => setConfirm(null)}>취소</button>
        </div>
      )}
      {note && <p role="status" aria-label="불러오기 결과">{note}</p>}

      {text("purpose", "목적")}
      {text("method", "방법 및 조건")}
      {text("conclusion", "고찰 및 결론")}

      <section aria-label="배합" className="panel" ref={formRef} data-step="배합">
        <h2>배합</h2>
        <p role="status" aria-label="빈 칸 경고">
          {exp.warnings.length > 0 && `배합이 빈 칸이 ${exp.warnings.length}개 있습니다. 결과 입력 전에 채우세요.`}
        </p>
        <table aria-label="시험 행">
          <thead>
            <tr>
              <th scope="col">No.</th>
              {exp.slots.map((s, i) => (
                <th scope="col" key={`${s.id}:${s.name}`} {...(writable ? { "data-formulation-drop": "", "data-slot-id": s.id } : {})}>
                  <input aria-label={`칸 ${i + 1} 이름`} placeholder="배합" defaultValue={s.name} readOnly={!writable} maxLength={50}
                    onBlur={(e) => {
                      const v = e.currentTarget.value;

                      if (writable && v !== s.name) saveSlots((cur) => cur.map((x) => ({ id: x.id, name: x.id === s.id ? v : x.name })), true);
                    }} />
                  {writable && (
                    <>
                      <button type="button" disabled={working || picked.length === 0} onClick={() => place(s, picked.map((p) => p.id))}>{slotName(s)} 칸에 놓기</button>
                      {exp.slots.length > 1 && (
                        <button type="button" disabled={working} aria-label={`${slotName(s)} 칸 지우기`}
                          onClick={() => saveSlots((cur) => cur.filter((x) => x.id !== s.id))}>칸 지우기</button>
                      )}
                    </>
                  )}
                </th>
              ))}
              <th scope="col">관리</th>
            </tr>
          </thead>
          <tbody>
            {exp.runs.map((r) => (
              <tr key={r.id}>
                <th scope="row" title={`${exp.code}#${r.run_no}`}>No.{r.run_no} <small>{r.label}</small></th>
                {exp.slots.map((s) => {
                  const f = r.formulations[s.id];

                  return (
                    <td key={s.id} {...(writable ? { "data-formulation-drop": "", "data-slot-id": s.id, "data-run-id": r.id } : {})}>
                      {f ? <>{f.code} v{f.version_no}{f.latest_version_no > f.version_no && ` · 새 버전 v${f.latest_version_no} 있음`}</> : "배합 없음"}
                      {writable && f && (
                        <> <button type="button" disabled={working} aria-label={`No.${r.run_no} ${slotName(s)} 비우기`}
                          onClick={() => link({ slot_id: s.id, run_id: r.id, clear: true }, () => `No.${r.run_no}의 ${slotName(s)} 칸을 비웠습니다.`)}>비우기</button></>
                      )}
                      {writable && picked.length === 1 && (
                        <> <button type="button" disabled={working} onClick={() => place(s, [picked[0].id], r.id, r.run_no)}>No.{r.run_no} {slotName(s)}에 놓기</button></>
                      )}
                    </td>
                  );
                })}
                <td>
                  {writable && (
                    <button type="button" disabled={working} aria-label={`No.${r.run_no} 삭제`}
                      onClick={() => (Object.keys(exp.result_table.cells[r.id] ?? {}).length > 0 ? setDelRun(r.id) : removeRun(r.id))}>행 삭제</button>
                  )}
                  {writable && delRun === r.id && (
                    <div role="group" aria-label={`No.${r.run_no} 삭제 확인`} className="notice danger">
                      <p>이 행의 결과 {Object.keys(exp.result_table.cells[r.id] ?? {}).length}개가 함께 지워집니다.</p>
                      <LoadingButton type="button" className="danger primary" busy={working} onClick={() => removeRun(r.id)}>삭제</LoadingButton>{" "}
                      <button type="button" onClick={() => setDelRun(null)}>취소</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {exp.runs.length === 0 && <tr><td colSpan={exp.slots.length + 2}>행이 없습니다. 배합번호를 넣으면 행(No.)이 생깁니다.</td></tr>}
          </tbody>
        </table>
        {writable && (
          <>
            <div><button type="button" disabled={working || exp.slots.length >= 6} onClick={() => saveSlots((cur) => [...cur.map((s) => ({ id: s.id, name: s.name })), { name: "" }])}>배합 칸 추가</button></div>
            <FormulationEntry projectId={exp.project_id} slots={exp.slots} tables={tables} unresolved={unresolved}
              onSubmit={(slot, t, tableId) => link({ slot_id: slot.id, text: t, table_id: tableId }, (n) => (n > 0 ? `${n}개를 ${slotName(slot)} 칸에 넣었습니다.` : ""))} />
            <FormulationPicker tables={tables} picked={picked} setPicked={setPicked} />
          </>
        )}
        <p role="status" aria-label="배합 넣기 결과">{linkMsg}</p>
      </section>

      <ResultTable exp={exp} writable={writable} working={working} onColumns={saveColumns} onCell={saveCell} />

      <AttachmentsArea exp={exp} writable={writable} onChange={(attachments) => { setExp((e) => e && { ...e, attachments }); }} />
    </main>
  );
}
