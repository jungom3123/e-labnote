import { api, type JsonBody } from "../../api/client";

export type Slot = { id: string; name: string; table_id: string | null };

export const slotName = (s: Slot) => s.name || "배합";

export type RunFormulation = {
  formulation_id: string; code: string; version_id: string; version_no: number; latest_version_no: number;
  table_id: string; table_code: string | null; table_name: string;
};

export type Run = { id: string; run_no: number; label: string; has_results: boolean; formulations: Record<string, RunFormulation | null> };

export type Attachment = {
  id: string; asset_id: string; asset_version_id: string; filename: string; caption: string;
  scan_state: "PENDING" | "CLEAN" | "QUARANTINED" | "FAILED"; byte_size: number;
};

export type Column = { item_id: string; name: string; unit: string; kind: "NUMBER" | "GRADE" | "TEXT"; grade_options: string[]; active: boolean; source: "TEMPLATE" | "EXTRA" };

export type Cell = { value: string; status: "MEASURED" | "NOT_MEASURED" | "BELOW_LIMIT" | "ABOVE_LIMIT" | "INVALID" };

export type ResultTable = {
  template: { template_id: string; name: string; version_id: string; version_no: number; latest_version_no: number; active: boolean } | null;
  columns: Column[]; cells: Record<string, Record<string, Cell>>;
};

export type Experiment = {
  id: string; project_id: string; project_code: string; code: string; title: string; status: "DRAFT" | "SUBMITTED";
  work_date: string | null; purpose: string; method: string; conclusion: string; slots: Slot[]; runs: Run[];
  warnings: { code: "EMPTY_SLOT"; run_id: string; run_no: number; slot_id: string }[]; attachments: Attachment[];
  owner: { id: string; display_name: string }; created_at: string; row_version: number; result_table: ResultTable;
};

export type ExperimentSummary = {
  id: string; project_id: string; project_code: string; code: string; title: string; status: "DRAFT" | "SUBMITTED";
  work_date: string | null; owner: { id: string; display_name: string }; run_count: number; row_version: number;
};

export type FormulationHit = {
  formulation_id: string; code: string; table_id: string; table_code: string | null; table_name: string; latest_version_id: string | null; latest_version_no: number | null;
};

/** 들어 있는 배합의 id 전부(중복 없이, 배합표 없는 옛 배합 포함). */
export const included = (x: Experiment) => [...new Set(x.runs.flatMap((r) => Object.values(r.formulations).flatMap((f) => (f ? [f.formulation_id] : []))))];

/** ids로 저장하면 지워질 행: 들어 있는 배합 가운데 하나라도 ids에 없는 행(서버 규칙과 같다). */
export const doomed = (x: Experiment, ids: string[]) =>
  x.runs.filter((r) => Object.values(r.formulations).some((f) => f && !ids.includes(f.formulation_id)));

const e = (id: string) => `/experiments/${id}`;

export const listExperiments = (o: { projectId?: string; q?: string }) => {
  const p = new URLSearchParams();

  if (o.projectId) p.set("project_id", o.projectId);

  if (o.q) p.set("q", o.q);

  return api.get<ExperimentSummary[]>(`/experiments?${p}`);
};

export const createExperiment = (body: JsonBody, key: string) => api.post<{ id: string; code: string }>("/experiments", body, key);

export const getExperiment = (id: string) => api.get<Experiment>(e(id));

export const patchExperiment = (id: string, version: number, fields: JsonBody, key: string) =>
  api.patch<{ version: number }>(e(id), { expected_row_version: version, ...fields }, key);


export const submitExperiment = (id: string, version: number, key: string) => api.post<Experiment>(`${e(id)}/submit`, { expected_row_version: version }, key);

export const discardExperiment = (id: string, reason: string, key: string) => api.post(`${e(id)}/discard`, { reason }, key);

export const putSlots = (id: string, version: number, slots: { id?: string; name: string }[], key: string) =>
  api.put<Experiment>(`${e(id)}/slots`, { expected_row_version: version, slots }, key);


export const loadFrom = (id: string, version: number, sourceId: string, key: string) =>
  api.post<{ experiment: Experiment; slots_kept: boolean; columns_kept?: boolean; columns_dropped?: string[] }>(`${e(id)}/load-from`, { expected_row_version: version, source_id: sourceId }, key);


/** 배합 선택 반영 명령. ids = 저장한 뒤 실험에 들어 있어야 하는 배합 전부. */
export const selectFormulations = (id: string, version: number, formulationIds: string[], key: string) =>
  api.put<Experiment>(`${e(id)}/formulations`, { expected_row_version: version, formulation_ids: formulationIds }, key);


export const deleteRun = (id: string, runId: string, version: number, key: string) =>
  api.del<Experiment>(`${e(id)}/runs/${runId}?expected_row_version=${version}`, key);


export const putResultColumns = (id: string, version: number, body: { template_version_id: string | null; extra_item_ids: string[] }, key: string) =>
  api.put<Experiment>(`${e(id)}/result-columns`, { expected_row_version: version, ...body }, key);


export const saveCells = (id: string, version: number, cells: { run_id: string; item_id: string; value: string | null }[], key: string) =>
  api.post<Experiment>(`${e(id)}/results`, { expected_row_version: version, cells }, key);


export const searchFormulations = (projectId: string, q: string, tableId?: string) =>
  api.get<FormulationHit[]>(`/projects/${projectId}/formulations?q=${encodeURIComponent(q)}${tableId ? `&table_id=${tableId}` : ""}`);


export const addAttachment = (id: string, assetVersionId: string, key: string) =>
  api.post<Experiment>(`${e(id)}/attachments`, { asset_version_id: assetVersionId, caption: "" }, key);


export const removeAttachment = (id: string, attachmentId: string, key: string) => api.del<Experiment>(`${e(id)}/attachments/${attachmentId}`, key);

/** 업로드 시작 → 바이트 전송 → 완료. 반환값은 붙일 원본 버전 ID. */
export async function uploadAttachment(id: string, file: File, key: string) {
  const { id: uid } = await api.post<{ id: string }>(`${e(id)}/attachment-uploads`, { filename: file.name, byte_size: file.size }, key);
  await api.putBytes(`/assets/uploads/${uid}/content`, file);
  const done = await api.post<{ version_id: string }>(`/assets/uploads/${uid}/complete`, {}, `${key}-c`);

  return done.version_id;
}
