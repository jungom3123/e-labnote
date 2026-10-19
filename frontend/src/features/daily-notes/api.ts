import type { DocNode, LegacyBody } from "../body/doc";
import { api, newRequestKey } from "../../api/client";

export type NumberState = "UNSET" | "LINKED" | "NONE";

export type Draft = {
  note_id: string;
  display_number: string;
  project_id: string;
  project_code: string;
  project_name: string;
  workflow_state: string;
  draft_version: number;
  title: string;
  work_date: string;
  result_summary: string;
  result_status: string;
  body_json: DocNode | LegacyBody;
  primary_experiment_state: NumberState;
  primary_experiment: { id: string; code: string; title: string } | null;
  experiment_none_reason: string | null;
  primary_formulation_state: NumberState;
  primary_formulation: { id: string; code: string; version_no: number } | null;
  formulation_none_reason: string | null;
  latest_submitted_revision_no: number | null;
  latest_finalized_revision_no: number | null;
  latest_finalized_revision_id: string | null;
  attachments?: { id: string; asset_id: string; asset_version_id: string; filename: string; caption: string; scan_state: string }[];
};

export type DraftResponse = { note_id: string; draft_version: number; etag: string; draft: Draft; warnings?: string[] };

export const etagOf = (d: Draft) => `"draft-${d.note_id}-${d.draft_version}"`;

export const listDay = (date: string) => api.get<{ items: Draft[] }>(`/notes?work_date=${date}`).then((r) => r.items);

export const createNote = (projectId: string, workDate: string, key: string) =>
  api.post<DraftResponse>("/notes", { project_id: projectId, work_date: workDate }, key);

export type DraftChanges = {
  title: string;
  result_status: string;
  result_summary: string;
  body_json: DocNode;
  primary_experiment_state: NumberState;
  primary_experiment_id: string | null;
  experiment_none_reason: string | null;
  primary_formulation_state?: NumberState;
  primary_formulation_version_id?: null;
  formulation_none_reason?: string | null;
};

export const saveDraft = (d: Draft, changes: DraftChanges, key: string) =>
  api.patch<DraftResponse>(`/notes/${d.note_id}/draft`, changes, key, { "If-Match": etagOf(d) });

export const discardNote = (noteId: string, reason: string) =>
  api.post(`/notes/${noteId}/lifecycle`, { action: "VOID", reason }, newRequestKey());

export const resumeReturned = (noteId: string) => api.post<DraftResponse>(`/notes/${noteId}/resume-returned`, {}, newRequestKey());

export const startAmendment = (noteId: string, baseRevisionId: string, reason: string) =>
  api.post<DraftResponse>(`/notes/${noteId}/amendments`, { base_revision_id: baseRevisionId, reason }, newRequestKey());

export const getDraft = (noteId: string) => api.get<DraftResponse>(`/notes/${noteId}/draft`);

export function todaySeoul(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
}
