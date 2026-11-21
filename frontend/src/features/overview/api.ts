import { api } from "../../api/client";

export type Overview = {
  projects: {
    id: string; code: string; name: string; status: "ACTIVE" | "ARCHIVED";
    experiments: { id: string; code: string; title: string; status: "DRAFT" | "SUBMITTED"; work_date: string | null; owner: { id: string; display_name: string } }[];
    tables: { id: string; code: string | null; name: string; role: string; formulations: { id: string; code: string }[] }[];
  }[];
  authors: { id: string; display_name: string; reports: { note_id: string; display_number: string; name: string; workflow_state: string; has_my_draft: boolean }[] }[];
  materials: { id: string; code: string; name: string }[];
};

export const getOverview = () => api.get<Overview>("/overview");
