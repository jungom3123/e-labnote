import { useEffect, useState } from "react";
import { Hint } from "../nav/Hint";
import {
  addVersion, asKind, clientKey, kindLabel, createItem, itemKey, createTemplate, useSubmitKey, errorText, getTemplate, itemLabel, listItems, listTemplates, retireTemplate,
  searchItems, splitOptions, updateItem, type Item, type NewItem, type TemplateDetail, type TemplateSummary,
} from "./api";
import type { JsonBody } from "../../api/client";
import { ItemPicker } from "./ItemPicker";
import { LoadingButton } from "../feedback/LoadingButton";
import { useRun } from "../feedback/useRun";
import { IconButton } from "../nav/IconButton";
import { LauncherIcon } from "../home/icons";
import { useSuggestions } from "../search/useSuggestions";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";

const searchAll = (q: string) => searchItems(q, true); // 사용 중지된 항목도: 같은 이름을 다시 만들지 않게

type Run = ReturnType<typeof useRun>["run"];

type Busy = { busy: boolean };

export function MeasurementTemplatesPanel({ canWrite = true }: { canWrite?: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [loaded, setLoaded] = useState(false); // 항목·템플릿 첫 응답(성공·실패)이 왔는가

  const reload = () => Promise.all([listItems().then(setItems), listTemplates().then(setTemplates)]);
  const { run, busy, error, setError } = useRun(reload);
  useEffect(() => { reload().catch((e) => setError(errorText(/* SAFETY: api()는 항상 Error(ApiError 포함)를 던진다. */ e as Error))).finally(() => setLoaded(true)); }, []);

  return (
    <>
      <ItemList items={items} loaded={loaded} canWrite={canWrite} run={run} />
      <TemplateList templates={templates} loaded={loaded} canWrite={canWrite} run={run} busy={busy} />
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function ItemList({ items, loaded, canWrite, run }: { items: Item[]; loaded: boolean; canWrite: boolean; run: Run }) {
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <section aria-label="측정 항목" className="panel">
      <h2>측정 항목 <Hint kind="info" text="실험 결과 표의 열 하나예요(이름·단위·종류). 연구실 공통으로 써요." /></h2>
      {!loaded && <Skeleton><SkeletonLines /></Skeleton>}
      <ul aria-label="측정 항목 목록">
        {items.map((i) => (
          <li key={i.id}>
            {i.name} · {i.unit || "단위 없음"} · {kindLabel(i)}
            {!i.active && " · 사용 중지"}
            {canWrite && <>{" "}<button onClick={() => setEditing(i.id)}>수정</button></>}
            {editing === i.id && <ItemEditor item={i} run={run} onDone={() => setEditing(null)} />}
          </li>
        ))}
      </ul>
      {canWrite && <ItemCreate run={run} />}
    </section>
  );
}

function ItemEditor({ item, run, onDone }: { item: Item; run: Run; onDone: () => void }) {
  const [name, setName] = useState(item.name);
  const [unit, setUnit] = useState(item.unit);
  const [opts, setOpts] = useState(item.grade_options.join(", "));
  const [active, setActive] = useState(item.active);

  const save = () => run(async () => {
    const patch: JsonBody = { name, unit, active };

    if (item.kind === "GRADE") patch.grade_options = splitOptions(opts);

    await updateItem(item.id, patch);
    onDone();
  });

  return (
    <section aria-label={`${item.name} 수정`} className="panel quiet">
      <label>이름 <input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>단위 <input value={unit} onChange={(e) => setUnit(e.target.value)} /></label>
      {item.kind === "GRADE" && <label>등급 선택지 <input value={opts} onChange={(e) => setOpts(e.target.value)} /></label>}
      <label><input type="checkbox" checked={!active} onChange={(e) => setActive(!e.target.checked)} /> 사용 중지</label>
      <div className="actions">
        <button onClick={onDone}>취소</button>
        <LoadingButton className="primary" onClick={save}>저장</LoadingButton>
      </div>
    </section>
  );
}

function ItemCreate({ run }: { run: Run }) {
  const submit = useSubmitKey();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [kind, setKind] = useState<Item["kind"]>("NUMBER");
  const [opts, setOpts] = useState("");
  const key = clientKey(name);
  const { found: similar } = useSuggestions(key ? name.trim() : "", searchAll);

  const dup = key ? similar.find((i) => i.key === itemKey(name, unit)) : undefined;
  const near = key ? similar.filter((i) => i !== dup && i.key.startsWith(key)).slice(0, 5) : [];
  const body: NewItem = { name: name.trim(), unit: unit.trim(), kind, grade_options: kind === "GRADE" ? splitOptions(opts) : [] };

  return (
    <div className="field-row">
      <label>이름 <input aria-label="새 측정 항목 이름" data-required aria-required="true" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>단위 <input value={unit} onChange={(e) => setUnit(e.target.value)} /></label>
      <label>종류
        <select value={kind} onChange={(e) => setKind(asKind(e.target.value))}>
          <option value="NUMBER">숫자</option><option value="GRADE">등급</option><option value="TEXT">글자</option>
        </select>
      </label>
      {kind === "GRADE" && <label>등급 선택지 <input value={opts} onChange={(e) => setOpts(e.target.value)} /></label>}
      {dup && <p role="status">같은 이름과 단위의 항목이 이미 있어요: {dup.name} ({dup.unit || "단위 없음"})</p>}
      {!dup && near.length > 0 && <p role="status">비슷한 항목: {near.map(itemLabel).join(", ")}</p>}
      <LoadingButton aria-label="측정 항목 추가" disabled={!key || !!dup}
        onClick={() => run(async () => { await createItem(body, submit.keyFor(JSON.stringify(body))); submit.done(); setName(""); setUnit(""); setOpts(""); })}>
        추가
      </LoadingButton>
    </div>
  );
}

function TemplateList({ templates, loaded, canWrite, run, busy }: { templates: TemplateSummary[]; loaded: boolean; canWrite: boolean; run: Run } & Busy) {
  const submit = useSubmitKey();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState<TemplateDetail | null>(null);

  useEffect(() => {
    if (!open) return;

    let live = true;

    getTemplate(open.id).then((d) => live && setOpen(d), () => undefined);

    return () => { live = false; };
  }, [templates]);

  const toggle = async (id: string) => setOpen(open?.id === id ? null : await getTemplate(id));

  return (
    <section aria-label="측정 템플릿" className="panel">
      <h2>측정 템플릿 <Hint kind="info" text="측정 항목을 순서대로 묶은 세트예요. 실험 결과 표의 열 구성이 되고, 고치면 새 버전이 돼요." /></h2>
      {!loaded && <Skeleton><SkeletonLines /></Skeleton>}
      <ul aria-label="측정 템플릿 목록">
        {templates.map((t) => (
          <li key={t.id}>
            <strong>{t.name}</strong> · {t.latest_version_no ? `버전 ${t.latest_version_no}` : "버전 없음"}
            {!t.active && " · 사용 중지"}
            {" "}<button onClick={() => run(() => toggle(t.id))}>{open?.id === t.id ? "접기" : "펼치기"}</button>
            {canWrite && t.active && (
              <>
                <button onClick={() => setEditing(t.id)}>새 버전</button>
                <button className="danger" onClick={() => run(async () => { await retireTemplate(t.id); })}>사용 중지</button>
              </>
            )}
            {open?.id === t.id && open.versions.map((v) => (
              <ol key={v.id} aria-label={`버전 ${v.version_no} 항목`}>{v.items.map((i) => <li key={i.id}>{i.name}</li>)}</ol>
            ))}
            {editing === t.id && <VersionEditor id={t.id} run={run} busy={busy} onDone={() => setEditing(null)} />}
          </li>
        ))}
      </ul>
      {canWrite && (
        <div className="field-row">
          <label>이름 <input aria-label="새 측정 템플릿 이름" data-required aria-required="true" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <LoadingButton aria-label="측정 템플릿 만들기" busy={busy} disabled={!name.trim()} onClick={() => run(async () => { await createTemplate(name.trim(), submit.keyFor(name.trim())); submit.done(); setName(""); })}>
            만들기
          </LoadingButton>
        </div>
      )}
    </section>
  );
}

function VersionEditor({ id, run, busy, onDone }: { id: string; run: Run; onDone: () => void } & Busy) {
  const [rows, setRows] = useState<Item[] | null>(null);
  const submit = useSubmitKey();

  useEffect(() => {
    let live = true;

    getTemplate(id).then((d) => live && setRows(d.versions.at(-1)?.items ?? []), () => live && setRows([]));

    return () => { live = false; };
  }, [id]);

  if (!rows) return <Skeleton><SkeletonLines rows={3} /></Skeleton>;

  const move = (i: number, d: number) => {
    const next = [...rows];

    [next[i], next[i + d]] = [next[i + d], next[i]];
    setRows(next);
  };

  const ids = rows.map((r) => r.id);
  const retired = rows.filter((r) => !r.active);

  return (
    <section aria-label="새 측정 템플릿 버전" className="panel quiet">
      <ol aria-label="템플릿 항목">
        {rows.map((r, i) => (
          <li key={r.id}>
            {r.name}{!r.active && " · 사용 중지"}{" "}
            <IconButton label="위로" icon={<LauncherIcon id="up" />} disabled={i === 0} onClick={() => move(i, -1)} />
            <IconButton label="아래로" icon={<LauncherIcon id="down" />} disabled={i === rows.length - 1} onClick={() => move(i, 1)} />
            <button onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>제거</button>
          </li>
        ))}
      </ol>
      {retired.length > 0 && <p role="status">사용 중지된 항목은 제거해야 저장할 수 있어요: {retired.map((r) => r.name).join(", ")}</p>}
      <ItemPicker taken={ids} onPick={(i) => setRows([...rows, i])} onCreated={() => run(async () => undefined)} />
      <div className="actions">
        <button onClick={onDone}>취소</button>
        <LoadingButton className="primary" disabled={busy || retired.length > 0}
          onClick={() => run(async () => { await addVersion(id, ids, submit.keyFor(ids.join(","))); submit.done(); onDone(); })}>
          버전 저장
        </LoadingButton>
      </div>
    </section>
  );
}
