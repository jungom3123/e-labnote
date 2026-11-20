import type { DocNode, LegacyBody } from "../body/doc";
import { api, newRequestKey } from "../../api/client";

export type ExcerptPart = "purpose" | "method" | "formulations" | "results" | "conclusion" | "attachments";

export type IncludedExperiment = {
  id: string; code: string; title: string; project_code: string;
  excerpts: { at: string; parts: ExcerptPart[]; run_nos: number[] | null }[];
};

export type Draft = {
  note_id: string;
  display_number: string;
  name: string;
  project_id: string | null; // 옛 노트만 값이 있다(읽기 전용)
  project_code: string | null;
  project_name: string | null;
  experiments_state: "UNSET" | "INCLUDED" | "NONE";
  no_experiments: boolean;
  experiments: IncludedExperiment[];
  legacy_formulation: { code: string; version_no: number } | null;
  workflow_state: string;
  draft_version: number;
  title: string;
  work_date: string;
  result_summary: string;
  body_json: DocNode | LegacyBody;
  latest_submitted_revision_no: number | null;
  latest_finalized_revision_no: number | null;
  latest_finalized_revision_id: string | null;
  attachments?: { id: string; asset_id: string; asset_version_id: string; filename: string; caption: string; scan_state: string }[];
};

export type DraftResponse = { note_id: string; draft_version: number; etag: string; draft: Draft; warnings?: string[] };

export const etagOf = (d: Draft) => `"draft-${d.note_id}-${d.draft_version}"`;

export type ReportRow = {
  note_id: string; display_number: string; name: string; title: string; workflow_state: string; revision_no: number | null;
  has_my_draft: boolean; author: { id: string; display_name: string }; created_date: string; updated_at: string;
};

export type ReportQuery = { mine: boolean; q: string; authorId: string; dateFrom: string; dateTo: string };

export function listReports(f: ReportQuery) {
  const p = new URLSearchParams({ scope: f.mine ? "mine" : "all" });

  if (f.q) p.set("q", f.q);

  if (f.authorId) p.set("author_id", f.authorId);

  if (f.dateFrom) p.set("date_from", f.dateFrom);

  if (f.dateTo) p.set("date_to", f.dateTo);

  return api.get<{ items: ReportRow[] }>(`/notes?${p}`).then((r) => r.items);
}

export const createNote = (key: string) => api.post<DraftResponse>("/notes", {}, key);

export type DraftChanges = {
  title: string;
  result_summary: string;
  body_json: DocNode;
  no_experiments: boolean;
};

export type ExcerptBody = { experiment_id: string; parts: ExcerptPart[]; run_ids: string[] | null; insert_at: number | null };

export const excerpt = (noteId: string, version: number, body: ExcerptBody, key: string) =>
  api.post<DraftResponse>(`/notes/${noteId}/excerpts`, { expected_draft_version: version, ...body }, key);

export const removeExperiment = (noteId: string, experimentId: string) =>
  api.del(`/notes/${noteId}/experiments/${experimentId}`, newRequestKey());

export const saveDraft = (d: Draft, changes: DraftChanges, key: string) =>
  api.patch<DraftResponse>(`/notes/${d.note_id}/draft`, changes, key, { "If-Match": etagOf(d) });

// 보고서를 지운 뒤 숨겨 둔 '내 보고서' 탭이 옛 목록을 들고 있지 않게 알린다(탭은 다시 보일 때 저절로 새로 읽지 않는다, A-98)
export const REPORTS_CHANGED = "eln:reports-changed";

export const discardNote = (noteId: string) =>
  api.post(`/notes/${noteId}/lifecycle`, { action: "VOID" }, newRequestKey());

export const resumeReturned = (noteId: string) => api.post<DraftResponse>(`/notes/${noteId}/resume-returned`, {}, newRequestKey());

export const startAmendment = (noteId: string, baseRevisionId: string, reason: string) =>
  api.post<DraftResponse>(`/notes/${noteId}/amendments`, { base_revision_id: baseRevisionId, reason }, newRequestKey());

export const getDraft = (noteId: string) => api.get<DraftResponse>(`/notes/${noteId}/draft`);

export function todaySeoul(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
}
