import { CommentThread } from "../history/CommentThread";
import { useEffect, useRef, useState } from "react";
import { ApiError, newRequestKey } from "../../api/client";
import { listTables, TableSummary } from "../formulation-table/api";
import {
  deleteRun, discardExperiment, doomed, Experiment, ExperimentSummary, getExperiment, included, loadFrom, patchExperiment,
  putResultColumns, putSlots, saveCells, selectFormulations, Slot, slotName, submitExperiment,
} from "./api";
import { AttachmentsArea } from "./AttachmentsArea";
import { ExperimentCombobox } from "./ExperimentCombobox";
import { FormulationSelectDialog } from "./FormulationSelectDialog";
import { ColumnsBody, ResultTable, SaveResult } from "./ResultTable";
import { DROP_EVENT, type DropDetail } from "../workspace/formulationDrag";
import { Hint } from "../nav/Hint";
import { IconButton } from "../nav/IconButton";
import { PageHead } from "../nav/PageHead";
import { Facts } from "../nav/Facts";
import { LauncherIcon } from "../home/icons";
import { ConfirmDialog } from "../feedback/ConfirmDialog";
import { Wizard } from "../feedback/Wizard";
import { Bone, Skeleton, SkeletonField, SkeletonLines } from "../feedback/Skeleton";
import { useTab } from "../workspace/Workspace";
import { showError, isFieldError } from "../feedback/feedback";

type Field = "title" | "purpose" | "method" | "conclusion";

type Fields = Record<Field, string>;

type Confirm = "submit" | "discard" | "load" | null;

const pick4 = (e: Experiment): Fields => ({ title: e.title, purpose: e.purpose, method: e.method, conclusion: e.conclusion });
const msgOf = showError;

/** 실험 상세(SC-15). 쓰기 버튼은 만든 사람(Author)에게만 보이며 서버가 다시 검사한다. */
export function ExperimentDetailPage({ experimentId, userId, userName, canWrite }: { experimentId: string; userId: string; userName: string; canWrite: boolean }) {
  const [exp, setExp] = useState<Experiment | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "error" | "ok">("loading");
  const [fields, setFields] = useState<Fields>({ title: "", purpose: "", method: "", conclusion: "" });
  const [saveState, setSaveState] = useState("");
  const [err, setErr] = useState("");
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(0);
  const [tables, setTables] = useState<TableSummary[] | null>(null); // null = 아직 안 옴(배합 선택 창 스켈레톤)
  const [selecting, setSelecting] = useState(false);
  const [linkMsg, setLinkMsg] = useState("");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [source, setSource] = useState<ExperimentSummary | null>(null);
  const [note, setNote] = useState("");
  const [delRun, setDelRun] = useState<{ id: string; no: number; cells: number } | null>(null);
  const expRef = useRef<Experiment | null>(null);
  const verRef = useRef(0);
  const savedRef = useRef<Fields>({ title: "", purpose: "", method: "", conclusion: "" });
  const chain = useRef<Promise<unknown>>(Promise.resolve()); // 쓰기는 앞 요청이 끝난 뒤 하나씩(row_version 하나로 직렬화)
  const seq = useRef(0);
  const tab = useTab();
  const formRef = useRef<HTMLElement>(null);
  const selectRef = useRef<(ids: string[]) => Promise<string | null>>(async () => null);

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

  useEffect(() => { if (exp) tab?.setTitle(exp.status === "DRAFT" ? "실험 작성" : "실험"); }, [exp?.status]);

  // 배합표 행 끌어다 놓기(T34): 실험의 배합 표 어디에 놓아도 선택 반영 명령으로 넣는다
  useEffect(() => {
    const el = formRef.current;

    if (!el || !writable) return;

    const onDrop = (ev: Event) => {
      // SAFETY: DROP_EVENT는 startFormulationDrag만 CustomEvent<DropDetail>로 보낸다.
      const { items, projectId, done } = (ev as CustomEvent<DropDetail>).detail;
      const e = expRef.current;

      if (!e || busyRef.current > 0) return done(false); // 버튼과 같은 잠금

      if (projectId !== e.project_id) {
        setLinkMsg("다른 프로젝트의 배합은 놓을 수 없어요.");

        return done(false);
      }

      const have = included(e);
      const add = items.map((i) => i.id).filter((id) => !have.includes(id));

      if (add.length === 0) {
        setLinkMsg("이미 들어 있는 배합이에요.");

        return done(false);
      }

      void selectRef.current([...have, ...add]).then((msg) => {
        if (msg) setLinkMsg(msg);

        done(msg === null);
      });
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
      setErr(`다른 창에서 먼저 고쳤거나 지금은 바꿀 수 없어요. ${x.message}`);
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
        fail(x instanceof Error ? x : new Error("요청을 처리하지 못했어요."));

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
    return write((ver) => deleteRun(experimentId, id, ver, newRequestKey())).then((e) => { if (e) apply(e); });
  }

  /** 선택 반영 명령을 보내고 화면을 맞춘다. null = 성공 또는 맨 위에 알린 실패, 글 = 입력 오류(422) 문장 */
  async function saveSelection(ids: string[]): Promise<string | null> {
    // SAFETY: 배합 선택은 실험이 불러와진 화면에서만 호출된다.
    const before = expRef.current as Experiment;
    const had = included(before);
    const added = ids.filter((id) => !had.includes(id)).length;
    const removed = had.filter((id) => !ids.includes(id)).length;
    const gone = doomed(before, ids).map((r) => `No.${r.run_no}`);
    let msg: string | null = null;

    const r = await write(async (ver) => {
      try {
        return await selectFormulations(experimentId, ver, ids, newRequestKey());
      } catch (x) {
        if (isFieldError(x)) {
          msg = Object.values(x.fields).join(" ");

          return undefined;
        }

        throw x;
      }
    });

    if (!r) return msg;

    apply(r);
    setLinkMsg([added > 0 && `${added}개를 넣었어요.`, removed > 0 && `${removed}개를 뺐어요.`, gone.length > 0 && `${gone.join(", ")} 행을 지웠어요.`].filter(Boolean).join(" "));

    return null;
  }

  selectRef.current = saveSelection;

  async function doSubmit() {
    const e = await write((ver) => submitExperiment(experimentId, ver, newRequestKey()));

    if (e) apply(e);
  }

  async function doDiscard(reason: string) {
    const r = await write(() => discardExperiment(experimentId, reason, newRequestKey()).then(() => true));

    if (r) {
      tab?.close();
      location.hash = "#/catalog";
    }
  }

  async function doLoad() {
    if (!source) return;

    const r = await write((ver) => loadFrom(experimentId, ver, source.id, newRequestKey()));

    if (!r) return;

    reset(r.experiment);
    setNote(`${r.slots_kept ? "행이 있어 배합 칸은 그대로 두었어요." : "목적·방법과 배합 칸 구성을 불러왔어요."}${r.columns_kept ? " 결과 값이 있어 결과 열도 그대로 두었어요." : ""}${r.columns_dropped?.length ? ` 사용 중지된 열은 빼고 가져왔어요: ${r.columns_dropped.join(", ")}` : ""}`);
    setSource(null);
  }

  if (state === "loading") {
    return (
      <div className="page">
        <Skeleton>
          <Bone kind="title" short />
          <Bone kind="label" />
          <section className="panel form-groups"><SkeletonField /><SkeletonField /><SkeletonField /><SkeletonField /></section>
          <section className="panel"><h2>배합</h2><SkeletonLines /></section>
        </Skeleton>
      </div>
    );
  }

  if (state === "missing") return <div className="page"><p role="alert">찾을 수 없어요.</p><a href="#/catalog">실험 목록</a></div>;

  if (state === "error" || !exp) return <div className="page"><p role="alert">실험을 불러오지 못했어요.</p><button onClick={() => load()}>다시 불러오기</button></div>;

  const working = busy > 0;

  const draft = exp.status === "DRAFT";

  const text = (f: Field, label: string) => (
    <label>{label}
      <textarea rows={4} readOnly={!writable} value={fields[f]} maxLength={20000}
        onChange={(e) => setFields({ ...fields, [f]: e.target.value })} onBlur={() => saveField(f)} className="wide" />
    </label>
  );

  return (
    <div className="page">
      {/* h1은 실험 이름(비면 번호), 옆에 제출됨 배지, 아래 이름 붙인 실험번호·실험일·작성한 사람(A-207, T56) */}
      <PageHead title={exp.title.trim() || exp.code} coach="이 실험이에요."
        meta={<>{!draft && <span className="badge ok">제출됨</span>}<span role="status" aria-label="저장 상태" className="name">{saveState}</span></>}
        sub={<Facts items={[["실험번호", exp.code], ["실험일", exp.work_date ?? "—"], ["작성한 사람", exp.owner.display_name]]} />}>
        {writable && (
          <>
            {draft && <div className="group"><button type="button" className="danger" onClick={() => setConfirm("discard")}>초안 폐기</button></div>}
            <div className="group"><IconButton label="이전 실험에서 불러오기" icon={<LauncherIcon id="import" />} popup="dialog" onClick={() => setConfirm("load")} /></div>
            {draft && <div className="group"><button type="button" className="primary" data-coach="다 썼으면 제출해요." aria-describedby="hint-exp-submit" onClick={() => setConfirm("submit")}>제출</button><Hint kind="info" id="hint-exp-submit" text="제출하면 로그인한 모든 사람이 봐요." /></div>}
          </>
        )}
      </PageHead>
      {err && (
        <p role="alert">{err} {conflict && <button type="button" onClick={() => load(true)}>다시 불러오기</button>}</p>
      )}
      {note && <p role="status" aria-label="불러오기 결과">{note}</p>}

      <section className="panel form-groups">
        <label data-coach="실험 제목을 써요.">제목
          <input className="wide" readOnly={!writable} value={fields.title} maxLength={300} onChange={(e) => setFields({ ...fields, title: e.target.value })} onBlur={() => saveField("title")} />
        </label>
        {text("purpose", "목적")}
        {text("method", "방법 및 조건")}
        {text("conclusion", "고찰 및 결론")}
      </section>

      <section aria-label="배합" className="panel" ref={formRef}>
        <div className="panel-head">
          <h2>배합</h2>
          {writable && <Hint text={"‘배합 선택’에서 배합표를 고르고 넣을 배합을 체크하세요. 배합을 넣으면 행(No.)이 생겨요. 체크를 풀면 그 배합이 빠져요.\n배합표 화면과 좌우로 나눠 놓고 번호 칸을 끌어다 놓아도 돼요."} />}
          {writable && <button type="button" disabled={working} onClick={() => setSelecting(true)}>배합 선택</button>}
        </div>
        <p role="status" aria-label="빈 칸 경고">
          {exp.warnings.length > 0 && `배합이 빈 칸이 ${exp.warnings.length}개 있어요. 결과 입력 전에 채우세요.`}
        </p>
        <div className="scroll-x" {...(writable ? { "data-formulation-drop": "" } : {})}>
        <table className="data" aria-label="시험 행">
          <thead>
            <tr>
              <th scope="col">No.</th>
              {exp.slots.map((s, i) => (
                <th scope="col" key={`${s.id}:${s.name}`}>
                  <input aria-label={`칸 ${i + 1} 이름`} placeholder="배합" defaultValue={s.name} readOnly={!writable} maxLength={50}
                    onBlur={(e) => {
                      const v = e.currentTarget.value;

                      if (writable && v !== s.name) saveSlots((cur) => cur.map((x) => ({ id: x.id, name: x.id === s.id ? v : x.name })), true);
                    }} />
                  {writable && (
                    <>
                      {exp.slots.length > 1 && (
                        <button type="button" disabled={working} aria-label={`${slotName(s)} 칸 지우기`}
                          onClick={() => saveSlots((cur) => cur.filter((x) => x.id !== s.id))}>칸 지우기</button>
                      )}
                    </>
                  )}
                </th>
              ))}
              <th scope="col" className="row-act"><span className="sr-only">동작</span></th>
            </tr>
          </thead>
          <tbody>
            {exp.runs.map((r) => (
              <tr key={r.id}>
                <th scope="row" title={`${exp.code}#${r.run_no}`}>No.{r.run_no}</th>
                {exp.slots.map((s) => {
                  const f = r.formulations[s.id];

                  return (
                    <td key={s.id}>
                      {f ? <>{f.code}{f.latest_version_no > f.version_no && ` v${f.version_no} · 새 버전 v${f.latest_version_no} 있음`}</> : "배합 없음"}
                    </td>
                  );
                })}
                <td className="row-act">
                  {writable && (
                    <IconButton label={`No.${r.run_no} 삭제`} icon={<LauncherIcon id="trash" />} disabled={working}
                      onClick={() => {
                        const cells = Object.keys(exp.result_table.cells[r.id] ?? {}).length;

                        if (cells > 0) setDelRun({ id: r.id, no: r.run_no, cells });
                        else removeRun(r.id);
                      }} />
                  )}
                </td>
              </tr>
            ))}
            {exp.runs.length === 0 && <tr><td className="empty" colSpan={exp.slots.length + 2}>행이 없어요.</td></tr>}
          </tbody>
        </table>
        </div>
        {selecting && <FormulationSelectDialog exp={exp} tables={tables} onSave={saveSelection} onClose={() => setSelecting(false)} />}
        <p role="status" aria-label="배합 넣기 결과">{linkMsg}</p>
        {delRun && (
          <ConfirmDialog title={`No.${delRun.no} 행을 삭제할까요?`} detail={`이 행의 결과 ${delRun.cells}개가 함께 지워져요.`} confirmLabel="삭제"
            onConfirm={() => removeRun(delRun.id)} onClose={() => setDelRun(null)} />
        )}
      </section>

      <ResultTable exp={exp} writable={writable} working={working} onColumns={saveColumns} onCell={saveCell} />

      <AttachmentsArea exp={exp} writable={writable} onChange={(attachments) => { setExp((e) => e && { ...e, attachments }); }} />

      {/* 실험 댓글(A-220): 보고서 의견과 같은 스레드. 멘션 백링크도 여기에 달린다 */}
      <CommentThread path={`/experiments/${exp.id}/comments`} userId={userId} userName={userName} noun="댓글" primary={false} />

      {confirm === "submit" && (
        <ConfirmDialog title="실험을 제출할까요?" detail="제출하면 로그인한 모든 사람이 봐요. 되돌릴 수 없어요. 제출 뒤에도 계속 고칠 수 있어요."
          confirmLabel="제출" tone="primary" onConfirm={doSubmit} onClose={() => setConfirm(null)} />
      )}
      {confirm === "discard" && (
        <ConfirmDialog title="초안을 폐기할까요?" detail="폐기하면 목록에서 사라져요." confirmLabel="폐기" reason={{ label: "폐기 사유", maxLength: 500 }}
          onConfirm={doDiscard} onClose={() => setConfirm(null)} />
      )}
      {confirm === "load" && (
        <Wizard title="이전 실험에서 불러오기" finishLabel="불러오기" busy={working}
          steps={[{
            name: "실험 검색", ready: !!source,
            body: (
              <>
                <ExperimentCombobox label="실험 검색" hideLabel excludeId={exp.id} onPick={setSource} />
                <p className="notice warn">목적·방법이 덮어써져요. 배합은 다시 골라야 해요.</p>
              </>
            ),
          }]}
          onFinish={async () => { await doLoad(); setSource(null); setConfirm(null); }} onCancel={() => { setSource(null); setConfirm(null); }} />
      )}
    </div>
  );
}
