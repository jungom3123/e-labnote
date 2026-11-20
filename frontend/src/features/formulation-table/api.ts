import { api, newRequestKey } from "../../api/client";
import type { DraftResponse } from "../daily-notes/api";

export type Column = { id: string; name: string; kind: "NUMBER" | "TEXT"; material_id: string | null };

export type Row = {
  formulation_id: string;
  code: string;
  version_id: string | null;
  version_no: number | null;
  cells: Record<string, string>;
  remark: string;
  unit: string;
  owner_id: string | null;
};

export type Table = {
  table_id: string | null; project_id: string; project_code: string; name: string; role: string; code: string | null; owner: Owner | null; position: number;
  format: string; unit: string; columns: Column[]; rows: Row[];
  number_prefix: string; next_serial: number; serial_width: number; // 새로 발급될 배합번호 안내(번호 규칙은 서버만 안다)
};

export type Owner = { id: string; display_name: string };

export type TableSummary = { id: string; name: string; role: string; code: string | null; owner: Owner | null; position: number; unit: string };

export type Material = { id: string; code: string; name: string; supplier_name: string; grade: string; aliases: string[] };

export type PreviewRow = { line: number; code: string; cells: Record<string, string>; remark: string; error: string };

export type Preview = { number_column: number; number_column_name: string; columns: Column[]; rows: PreviewRow[] };

const base = (projectId: string) => `/projects/${projectId}/formulation-table`;
const tbl = (tableId: string) => `/formulation-tables/${tableId}`;

/** 노트 삽입 대화상자용: 기본 표. */
export const getTable = (projectId: string) => api.get<Table>(base(projectId));
export const listTables = (projectId: string) => api.get<TableSummary[]>(`/projects/${projectId}/formulation-tables`);

export const createTable = (projectId: string, body: { name: string; role: string; code: string }, key: string) =>
  api.post<TableSummary>(`/projects/${projectId}/formulation-tables`, body, key);

export const updateTable = (tableId: string, body: { name: string; role: string }) => api.patch(tbl(tableId), body, newRequestKey());

export const copyTable = (tableId: string, body: { name: string; role: string; code: string }, key: string) =>
  api.post<{ table_id: string }>(`${tbl(tableId)}/copy`, body, key);

export const getTableById = (tableId: string) => api.get<Table>(tbl(tableId));
export const searchMaterials = (q: string) => api.get<Material[]>(`/materials?q=${encodeURIComponent(q)}`);

// 표가 아직 없으면(table_id null) 서버가 기본 표를 만드는 프로젝트 별칭 경로를 쓴다.
const target = (t: Table) => (t.table_id ? tbl(t.table_id) : base(t.project_id));

export const previewPaste = (t: Table, text: string, numberColumn: number | null) =>
  api.post<Preview>(`${target(t)}/paste-preview`, { text, number_column: numberColumn });

export const commitPaste = (t: Table, body: { text: string; unit: string; number_column: number | null; skip_error_rows: boolean }, key: string) =>
  api.post<{ paste_id: string; created: number; skipped: { line: number; code: string; error: string }[] }>(`${target(t)}/pastes`, body, key);

export const addColumn = (t: Table, body: { material_id: string } | { name: string; kind: Column["kind"] }, key: string) =>
  api.post<Column>(`${target(t)}/columns`, body, key);

export const setUnit = (t: Table, unit: string) => api.put(`${target(t)}/unit`, { unit }, newRequestKey());

export const addRow = (t: Table, body: { serial: number; cells?: Record<string, string>; remark?: string } | { cells: Record<string, string>; remark: string } | { copy_from: string }, key: string) =>
  api.post<{ formulation_id: string; code: string; version_id: string | null; version_no: number | null }>(`${target(t)}/rows`, body, key);

export const saveRow = (formulationId: string, body: { cells: Record<string, string>; remark: string; expected_version_no: number | null }) =>
  api.put<{ version_id: string; version_no: number }>(`/formulation-table/rows/${formulationId}`, body, newRequestKey());

export const insertIntoNote = (
  noteId: string,
  body: { source_project_id: string; version_ids: string[]; column_ids: string[]; include_remark: boolean; expected_draft_version: number },
  key: string,
) => api.post<DraftResponse>(`/notes/${noteId}/table-inserts`, body, key);
