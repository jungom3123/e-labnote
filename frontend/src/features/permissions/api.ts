import { api, ApiError } from "../../api/client";

export type ScopeType = "SYSTEM" | "PROJECT" | "COLLECTION";

export type Ownership = "ANY" | "SELF";

export type Effect = "ALLOW" | "DENY";

export type Custom = { action: string; ownership: Ownership; effect: Effect };

export type ScopeAccess = { roles: string[]; custom: Custom[] };

export type Grant = { action: string; scope_type: ScopeType; scope_id: string | null; ownership: Ownership };

export type CatalogItem = {
  action: string; label: string; description: string; group: string; scope_types: ScopeType[]; ownership: boolean; self_only: boolean;
};

export type RoleDef = { name: string; label: string; scope_type: ScopeType; version: number; grants: { action: string; ownership: Ownership }[] };

export type Access = {
  user_id: string;
  authz_epoch: number;
  policy_version: string;
  system: ScopeAccess;
  projects: ({ project_id: string; code: string; name: string } & ScopeAccess)[];
  collections: { collection_id: string; name: string; custom: Custom[] }[];
  effective: Grant[];
  catalog: CatalogItem[];
  roles: RoleDef[];
  outside_scope_count: number;
};

/** PUT·미리보기 본문. 전체 교체라 system·모든 프로젝트·모든 묶음을 늘 보낸다(빠진 항목은 지워진다). */
export type AccessBody = {
  system: ScopeAccess;
  projects: ({ project_id: string } & ScopeAccess)[];
  collections: { collection_id: string; custom: Custom[] }[];
};

export type Preview = { added: Grant[]; removed: Grant[]; effective: Grant[] };

export const getAccess = (id: string) => api.get<Access>(`/users/${id}/access`);

export const putAccess = (id: string, body: AccessBody & { expected_authz_epoch: number; reason: string }, key: string) =>
  api.put<{ resource_id: string; version: number; replayed: boolean }>(`/users/${id}/access`, body, key);

export const previewAccess = (id: string, body: AccessBody) => api.post<Preview>(`/users/${id}/access/preview`, body);

export const getRoles = () => api.get<{ roles: RoleDef[]; catalog: CatalogItem[] }>("/roles");

export const putRole = (name: string, body: { grants: RoleDef["grants"]; expected_version: number; reason: string }, key: string) =>
  api.put<{ resource_id: string; version: number; replayed: boolean }>(`/roles/${name}`, body, key);

/** 화면 행 묶음 순서(설계 §7). */
export const GROUPS = ["노트", "검토·의견", "프로젝트 관리", "시스템 관리", "자료 묶음", "내보내기"];

export const errorText = (cause: unknown) =>
  cause instanceof ApiError ? [cause.message, ...Object.values(cause.fields)].join(" ") : String(cause);
