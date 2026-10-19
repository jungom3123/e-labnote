import type { DocNode, LegacyBody } from "../body/doc";
import { api, newRequestKey } from "../../api/client";

export type Reviewer = { id: string; login_name: string; display_name: string };

export type Attestation = { kind: string; actor_name: string; statement: string; occurred_at: string; content_hash: string };

export type Revision = {
  id: string;
  revision_no: number;
  snapshot_hash: string;
  submitted_at: string;
  review_status: string | null;
  amendment_reason: string;
  attestations: Attestation[];
  snapshot?: Snapshot;
};

export type Snapshot = {
  title: string;
  display_number: string;
  work_date: string;
  result_status: string;
  result_summary: string;
  purpose: string;
  interpretation: string;
  body_json: DocNode | LegacyBody;
  project: { code: string; name: string };
  primary_experiment_state: string;
  primary_experiment: { code: string; title: string } | null;
  experiment_none_reason: string | null;
  primary_formulation_state: string;
  primary_formulation: { code: string; version_no: number; registration_status: string } | null;
  formulation_none_reason: string | null;
  attachments: { filename: string; sha256: string; caption: string }[];
  author: { display_name: string };
  submitted_by: { display_name: string };
  handed_over: boolean;
  amendment_reason: string;
};

export type InboxItem = { id: string; row_version: number; display_number: string; revision_no: number; revision_id: string; title: string; project_code: string; submitted_by: string };

export type ReviewDetail = { id: string; status: string; row_version: number; statement: string; revision: Revision };

/** 서명 직전 재인증(5분 유효). 암호는 서명 기록에 남지 않는다. */
export const reauthenticate = (password: string) =>
  api.post<{ auth_event_id: string }>("/auth/reauthenticate", { password }).then((r) => r.auth_event_id);

export const listReviewers = (projectId: string) => api.get<Reviewer[]>(`/projects/${projectId}/reviewers`);

export type Submission = { expected_draft_version: number; reviewer_id: string; auth_event_id: string; statement_version: string };

export type Decision = {
  expected_review_version: number; target_revision_id: string; decision: "APPROVE" | "RETURN"; reason: string; auth_event_id: string | null;
};

export const submitNote = (noteId: string, body: Submission) =>
  api.post<{ revision_id: string; revision_no: number }>(`/notes/${noteId}/submissions`, body, newRequestKey());

export const listInbox = () => api.get<InboxItem[]>("/reviews");
export const getReview = (id: string) => api.get<ReviewDetail>(`/reviews/${id}`);
export const decide = (id: string, body: Decision) => api.post(`/reviews/${id}/decisions`, body, newRequestKey());
export const listRevisions = (noteId: string) => api.get<Revision[]>(`/notes/${noteId}/revisions`);
