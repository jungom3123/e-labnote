import { api } from "../../api/client";

export type ProjectStatus = "ACTIVE" | "CLOSED" | "ARCHIVED";
export type Project = {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
  is_common: boolean;
  folder_id: string | null;
  row_version: number;
};
export type Folder = { id: string; name: string; parent_id: string | null; display_order: number };

export const STATUS_LABEL: Record<ProjectStatus, string> = { ACTIVE: "진행", CLOSED: "종료", ARCHIVED: "보관" };

export const listProjects = () => api.get<Project[]>("/projects");
export const listFolders = () => api.get<Folder[]>("/folders");
