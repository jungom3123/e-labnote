import { api, newRequestKey, type JsonBody } from "../../api/client";
import type { DocNode } from "../body/doc";
import { seoulDay } from "../dates/seoul";

export type TicketStatus = "TODO" | "DOING" | "DONE";

export type Priority = "HIGHEST" | "HIGH" | "MEDIUM" | "LOW" | "NONE";

export const STATUSES: TicketStatus[] = ["TODO", "DOING", "DONE"];
export const PRIORITIES: Priority[] = ["NONE", "HIGHEST", "HIGH", "MEDIUM", "LOW"]; // 고르는 칸은 `-`(선택 안 함)가 맨 위(A-225)
export const STATUS_LABEL: Record<TicketStatus, string> = { TODO: "할 일", DOING: "진행 중", DONE: "완료" };
export const PRIORITY_LABEL: Record<Priority, string> = { NONE: "-", HIGHEST: "매우 높음", HIGH: "높음", MEDIUM: "보통", LOW: "낮음" };

export type Person = { id: string; name: string; initials: string };

export type WorkArea = { id: string; project_id: string; name: string; rank: number; created_by: string | null };

export type FieldKind = "TEXT" | "NUMBER" | "DATE" | "SELECT";

export type TicketField = { id: string; name: string; kind: FieldKind; options: string[] };

export const FIELD_KIND_LABEL: Record<FieldKind, string> = { TEXT: "글", NUMBER: "숫자", DATE: "날짜", SELECT: "선택" };

/** 이 사용자가 이 티켓에 할 수 있는 일(A-223). 서버가 다시 검사한다 */
export type TicketCan = { complete: boolean; transfer: boolean; co_assignees: boolean };

export type Ticket = {
  id: string;
  key: string;
  title: string;
  status: TicketStatus;
  priority: Priority;
  project: { id: string; code: string; name: string };
  work_area: { id: string; name: string };
  tree_rank: number;
  assignee: Person | null;
  co_assignees: Person[];
  reporter: Person;
  custom: Record<string, string>;
  can: TicketCan;
  start_date: string | null;
  due_date: string | null;
  description: DocNode | null;
  board_rank: number;
  row_version: number;
  created_at: string;
  updated_at: string;
  deleted: boolean;
};

export type TicketSort = "key" | "due" | "priority" | "assignee" | "status" | "updated" | "rank" | "tree";

export type TicketQuery = { project?: string; status?: string; assignee?: string; sort?: TicketSort; dir?: "asc" | "desc" };

export type TicketChanges = Partial<{
  work_area_id: string; title: string; status: TicketStatus; priority: Priority; assignee_id: string; co_assignee_ids: string[];
  start_date: string | null; due_date: string | null; description: DocNode | null; custom: Record<string, string | null>;
}>;

export const ticketHref = (key: string) => `#/tickets/${key}`;

export function listTickets(q: TicketQuery) {
  const params = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]));

  return api.get<Ticket[]>(`/tickets?${params}`);
}

export const getTicket = (key: string) => api.get<Ticket>(`/tickets/${encodeURIComponent(key)}`);
export const listAssignees = () => api.get<Person[]>("/tickets/assignees");
export const createTicket = (body: JsonBody) => api.post<{ id: string; key: string }>("/tickets", body, newRequestKey());

export const updateTicket = (t: Ticket, changes: TicketChanges) =>
  api.patch(`/tickets/${encodeURIComponent(t.key)}`, { ...changes, expected_row_version: t.row_version }, newRequestKey());

export const moveTicket = (t: Ticket, status: TicketStatus, beforeKey: string | null) =>
  api.post(`/tickets/${encodeURIComponent(t.key)}/move`, { status, before_key: beforeKey, expected_row_version: t.row_version }, newRequestKey());

export const placeTicket = (t: Ticket, workAreaId: string, beforeKey: string | null) =>
  api.post(`/tickets/${encodeURIComponent(t.key)}/place`, { work_area_id: workAreaId, before_key: beforeKey, expected_row_version: t.row_version }, newRequestKey());

export const listAreas = () => api.get<WorkArea[]>("/tickets/areas");
export const createArea = (projectId: string, name: string) => api.post<{ id: string }>("/tickets/areas", { project_id: projectId, name }, newRequestKey());
export const renameArea = (id: string, name: string) => api.patch(`/tickets/areas/${id}`, { name }, newRequestKey());
export const moveArea = (id: string, beforeId: string | null) => api.post(`/tickets/areas/${id}/move`, { before_id: beforeId }, newRequestKey());
export const deleteArea = (id: string) => api.del(`/tickets/areas/${id}`, newRequestKey());

export const listFields = () => api.get<TicketField[]>("/tickets/fields");
export const createField = (body: JsonBody) => api.post<{ id: string }>("/tickets/fields", body, newRequestKey());
export const updateField = (id: string, body: JsonBody) => api.patch(`/tickets/fields/${id}`, body, newRequestKey());
export const deleteField = (id: string) => api.del(`/tickets/fields/${id}`, newRequestKey());

/** 대표·공동 담당자 이름: "김가나 외 2명" */
export const assigneeText = (t: Ticket) => (t.assignee ? t.assignee.name + (t.co_assignees.length ? ` 외 ${t.co_assignees.length}명` : "") : "—");

export const deleteTicket = (t: Ticket) => api.del(`/tickets/${encodeURIComponent(t.key)}`, newRequestKey());

/** 기한 지남(D-86): 마감일이 오늘(서울)보다 앞이고 완료가 아니다. 정상은 표시하지 않는다. */
export const isOverdue = (t: Ticket, today = seoulDay()) => t.due_date !== null && t.status !== "DONE" && t.due_date < today;
