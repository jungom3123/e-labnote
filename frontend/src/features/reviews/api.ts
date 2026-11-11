import type { DocNode, LegacyBody } from "../body/doc";
import { api, newRequestKey } from "../../api/client";
import { expNo } from "../experiments/ExperimentCombobox";

export type Reviewer = { id: string; login_name: string; display_name: string };

export type Attestation = { kind: string; actor_name: string; statement: string; occurred_at: string; content_hash: string };

export type Revision = {
  id: string;
  name?: string;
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
  name?: string; // 스냅샷 schema 2는 제목_V{n}
  project: { code: string; name: string } | null;
  no_experiments?: boolean;
  experiments?: { code: string; title: string; project: { code: string }; excerpts: { parts: string[] }[] }[]; // schema 2
  primary_experiment?: { code: string; title: string } | null; // schema 1(옛 개정본)
  experiment_none_reason?: string | null;
  primary_formulation?: { code: string; version_no: number } | null;
  formulation_none_reason?: string | null;
  attachments: { filename: string; sha256: string; caption: string }[];
  author: { display_name: string };
  submitted_by: { display_name: string };
  handed_over: boolean;
  amendment_reason: string;
};

const NONE_REASON = new Map(Object.entries({ NON_EXPERIMENT: "실험 아님", ONE_OFF: "일회성 업무", OTHER: "기타" }));

/** 개정본이 포함한 실험 한 줄. 스냅샷 schema 2는 포함 목록, schema 1(옛 개정본)은 대표 실험·배합을 그대로 읽는다. */
export function experimentsLine(s: Snapshot): string {
  if (s.experiments) {
    return `포함한 실험: ${s.experiments.length ? s.experiments.map((x) => `${expNo({ project_code: x.project.code, code: x.code })} · ${x.title}`).join(", ") : "없음"}`;
  }

  const none = (reason?: string | null) => `없음 (${NONE_REASON.get(reason ?? "") ?? ""})`;
  const e = s.primary_experiment;
  const f = s.primary_formulation;

  return `실험번호: ${e ? `${e.code} · ${e.title}` : none(s.experiment_none_reason)} · 배합번호: ${f ? `${f.code} v${f.version_no}` : none(s.formulation_none_reason)}`;
}

export type InboxItem = { id: string; row_version: number; display_number: string; revision_no: number; revision_id: string; name?: string; title: string; project_code: string; submitted_by: string };

export type ReviewDetail = { id: string; status: string; row_version: number; statement: string; revision: Revision };

/** 서명 직전 재인증(5분 유효). 암호는 서명 기록에 남지 않는다. */
export const reauthenticate = (password: string) =>
  api.post<{ auth_event_id: string }>("/auth/reauthenticate", { password }).then((r) => r.auth_event_id);

// 프로젝트 없는 보고서(T32)용 경로는 /reviewers(명세 5.5: 구현자가 정함 — 백엔드와 맞출 것). 옛 노트는 기존 경로
export const listReviewers = (projectId: string | null) => api.get<Reviewer[]>(projectId ? `/projects/${projectId}/reviewers` : "/reviewers");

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
