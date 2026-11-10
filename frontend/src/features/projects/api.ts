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
  formulation_format: FormulationFormat | null;
};

export type FormulationFormat = "HASH" | "F" | "PROJECT_SERIAL" | "PROJECT_EXP";

export const FORMAT_LABEL: Record<FormulationFormat, string> = {
  HASH: "# 21",
  F: "F1",
  PROJECT_SERIAL: "약어-일련번호 (PAM-011)",
  PROJECT_EXP: "약어-실험번호-배합번호",
};

export type Folder = { id: string; name: string; parent_id: string | null; display_order: number };

export const STATUS_LABEL: Record<ProjectStatus, string> = { ACTIVE: "진행", CLOSED: "종료", ARCHIVED: "보관" };

export const listProjects = () => api.get<Project[]>("/projects");
export const listFolders = () => api.get<Folder[]>("/folders");
