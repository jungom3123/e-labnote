import { api, newRequestKey } from "../../api/client";
import type { DraftResponse } from "../daily-notes/api";

export type Column = { id: string; name: string; kind: "NUMBER" | "TEXT" };

export type Row = {
  formulation_id: string;
  code: string;
  version_id: string | null;
  version_no: number | null;
  cells: Record<string, string>;
  remark: string;
  unit: string;
};

export type Table = { project_id: string; project_code: string; format: string | null; unit: string; columns: Column[]; rows: Row[] };

export type PreviewRow = { line: number; code: string; cells: Record<string, string>; remark: string; error: string };

export type Preview = { number_column: number; number_column_name: string; columns: Column[]; rows: PreviewRow[] };

const base = (projectId: string) => `/projects/${projectId}/formulation-table`;

export const getTable = (projectId: string) => api.get<Table>(base(projectId));

export const previewPaste = (projectId: string, text: string, numberColumn: number | null) =>
  api.post<Preview>(`${base(projectId)}/paste-preview`, { text, number_column: numberColumn });

export const commitPaste = (projectId: string, body: { text: string; unit: string; number_column: number | null; skip_error_rows: boolean }, key: string) =>
  api.post<{ paste_id: string; created: number; skipped: { line: number; code: string; error: string }[] }>(`${base(projectId)}/pastes`, body, key);

export const addColumn = (projectId: string, name: string, kind: Column["kind"]) =>
  api.post<Column>(`${base(projectId)}/columns`, { name, kind }, newRequestKey());

export const setUnit = (projectId: string, unit: string) => api.put(`${base(projectId)}/unit`, { unit }, newRequestKey());

export const addRow = (projectId: string, body: { experiment_code?: string; work_date?: string; serial?: number }) =>
  api.post<{ id: string; code: string }>(`${base(projectId)}/rows`, body, newRequestKey());

export const saveRow = (formulationId: string, body: { cells: Record<string, string>; remark: string; expected_version_no: number | null }) =>
  api.put<{ version_id: string; version_no: number }>(`/formulation-table/rows/${formulationId}`, body, newRequestKey());

export const insertIntoNote = (
  noteId: string,
  body: { source_project_id: string; version_ids: string[]; column_ids: string[]; include_remark: boolean; expected_draft_version: number },
  key: string,
) => api.post<DraftResponse>(`/notes/${noteId}/table-inserts`, body, key);
