import { api, newRequestKey, type JsonBody } from "../../api/client";
import type { DocNode } from "../body/doc";
import { seoulDay } from "../dates/seoul";

export type TicketStatus = "TODO" | "DOING" | "DONE";

export type Priority = "HIGHEST" | "HIGH" | "MEDIUM" | "LOW";

export const STATUSES: TicketStatus[] = ["TODO", "DOING", "DONE"];
export const PRIORITIES: Priority[] = ["HIGHEST", "HIGH", "MEDIUM", "LOW"];
export const STATUS_LABEL: Record<TicketStatus, string> = { TODO: "할 일", DOING: "진행 중", DONE: "완료" };
export const PRIORITY_LABEL: Record<Priority, string> = { HIGHEST: "매우 높음", HIGH: "높음", MEDIUM: "보통", LOW: "낮음" };

export type Person = { id: string; name: string; initials: string };

export type Ticket = {
  id: string;
  key: string;
  title: string;
  status: TicketStatus;
  priority: Priority;
  project: { id: string; code: string; name: string };
  assignee: Person | null;
  reporter: Person;
  start_date: string | null;
  due_date: string | null;
  description: DocNode | null;
  board_rank: number;
  row_version: number;
  created_at: string;
  updated_at: string;
  deleted: boolean;
};

export type TicketSort = "key" | "due" | "priority" | "assignee" | "status" | "updated" | "rank";

export type TicketQuery = { project?: string; status?: string; assignee?: string; sort?: TicketSort; dir?: "asc" | "desc" };

export type TicketChanges = Partial<{ title: string; status: TicketStatus; priority: Priority; assignee_id: string | null; start_date: string | null; due_date: string | null; description: DocNode | null }>;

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

export const deleteTicket = (t: Ticket) => api.del(`/tickets/${encodeURIComponent(t.key)}`, newRequestKey());

/** 기한 지남(D-86): 마감일이 오늘(서울)보다 앞이고 완료가 아니다. 정상은 표시하지 않는다. */
export const isOverdue = (t: Ticket, today = seoulDay()) => t.due_date !== null && t.status !== "DONE" && t.due_date < today;
