import { api, ApiError } from "../../api/client";

export type Me = { id: string; login_name: string; display_name: string; mode: "WORKSPACE" | "REVIEW_ONLY" };

export async function loadMe(): Promise<Me | null> {
  try {
    return await api.get<Me>("/me");
  } catch (e) {
    // 인증 안 됨은 403 AUTHENTICATION_REQUIRED (401 가정 금지)
    if (e instanceof ApiError && e.code === "AUTHENTICATION_REQUIRED") return null;
    throw e;
  }
}

export const login = (login_name: string, password: string, reviewOnly = false) =>
  api.post<Me>("/auth/login", { login_name, password, ...(reviewOnly ? { mode: "REVIEW_ONLY" } : {}) });
export const logout = () => api.post<void>("/auth/logout");
