import { api, newRequestKey, type JsonBody } from "../../api/client";

export type Definition = {
  formulation_ids: string[]; item_ids: string[]; excluded_run_ids: string[];
  manual_rows: { label: string; cells: Record<string, string> }[];
};

export type PivotCell = { value: string; status: "MEASURED" | "NOT_MEASURED" | "BELOW_LIMIT" | "ABOVE_LIMIT" | "INVALID" };

export type PivotColumn = { item_id: string; name: string; unit: string; kind: "NUMBER" | "GRADE" | "TEXT"; grade_options: string[]; active: boolean };

export type PivotRow = {
  run_id: string; experiment_id: string; experiment_code: string; project_code: string; run_no: number; label: string;
  work_date: string | null; experiment_status: "SUBMITTED" | "DRAFT"; group_formulation_id: string;
  formulations: { slot_name: string; formulation_id: string | null; code: string | null; version_no: number | null }[];
  cells: Record<string, PivotCell>;
};

export type Pivot = {
  formulations: { formulation_id: string; code: string; project_code: string; table_name: string; row_count: number }[];
  columns: PivotColumn[]; rows: PivotRow[]; manual_rows: { label: string; cells: Record<string, PivotCell> }[];
  summary: Record<string, { count: number; min: string; max: string; mean: string }>;
  excluded: { run_id: string; label: string }[]; available_items: PivotColumn[]; truncated: boolean;
};

export type Comparison = Definition & {
  id: string; name: string; owner: { id: string; display_name: string }; row_version: number; created_at: string; updated_at: string;
};

export type ComparisonRow = {
  id: string; name: string; owner: { id: string; display_name: string };
  formulation_count: number; item_count: number; manual_row_count: number; updated_at: string; row_version: number;
};

const body = (d: Definition): JsonBody => d;

export const getPivot = (d: Definition) => api.post<Pivot>("/comparisons/pivot", body(d));

export const downloadCsv = (d: Definition, summary: boolean) => api.postBlob(`/comparisons/pivot.csv${summary ? "" : "?summary=0"}`, body(d));

export const listComparisons = () => api.get<ComparisonRow[]>("/comparisons");

export const getComparison = (id: string) => api.get<Comparison>(`/comparisons/${id}`);

export const createComparison = (name: string, d: Definition, key: string) => api.post<Comparison>("/comparisons", { name, ...body(d) }, key);

export const updateComparison = (id: string, version: number, name: string, d: Definition, key: string) =>
  api.put<Comparison>(`/comparisons/${id}`, { expected_row_version: version, name, ...body(d) }, key);

export const deleteComparison = (id: string) => api.del<void>(`/comparisons/${id}`, newRequestKey());
