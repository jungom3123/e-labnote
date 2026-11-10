import { useRef } from "react";
import { api, ApiError, newRequestKey, type JsonBody } from "../../api/client";

export type Item = {
  id: string; name: string; key: string; unit: string; kind: "NUMBER" | "GRADE" | "TEXT"; grade_options: string[];
  active: boolean; created_by: string | null; created_at: string;
};

export type TemplateSummary = { id: string; name: string; active: boolean; latest_version_no: number | null; latest_version_id: string | null };

export type TemplateDetail = TemplateSummary & { versions: { id: string; version_no: number; items: Item[] }[] };

export type NewItem = { name: string; unit: string; kind: Item["kind"]; grade_options: string[] };

/** 서버 core.validation.norm_key와 같은 식(NFKC → 소문자 → 공백 제거). 서버가 최종 판정한다. */
export const clientKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

// 서버 item_key와 같은 식: 단위가 다르면 다른 항목(O-26)
export const itemKey = (name: string, unit: string) => `${clientKey(name)}\u001f${clientKey(unit)}`;
export const asKind = (v: string): Item["kind"] => (v === "GRADE" || v === "TEXT" ? v : "NUMBER");
export const kindLabel = (i: Item) => (i.kind === "NUMBER" ? "숫자" : i.kind === "TEXT" ? "글자" : `등급: ${i.grade_options.join("/")}`);
export const splitOptions = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
export const errorText = (e: Error) => (e instanceof ApiError ? Object.values(e.fields ?? {}).join(" ") || e.message : e.message);
export const itemLabel = (i: Item) => `${i.name} (${i.unit || "단위 없음"})`;

export const searchItems = (q: string, inactive = false) =>
  api.get<Item[]>(`/measurement-items?q=${encodeURIComponent(q)}${inactive ? "&include_inactive=1" : ""}`);

export const listItems = () => api.get<Item[]>("/measurement-items?include_inactive=1");
export const createItem = (b: NewItem, key: string) => api.post<{ id: string }>("/measurement-items", { ...b }, key);
export const updateItem = (id: string, b: JsonBody) => api.patch(`/measurement-items/${id}`, b, newRequestKey());
export const listTemplates = () => api.get<TemplateSummary[]>("/measurement-templates?include_inactive=1");
export const getTemplate = (id: string) => api.get<TemplateDetail>(`/measurement-templates/${id}`);
export const createTemplate = (name: string, key: string) => api.post("/measurement-templates", { name }, key);
export const addVersion = (id: string, item_ids: string[], key: string) => api.post(`/measurement-templates/${id}/versions`, { item_ids }, key);
export const retireTemplate = (id: string) => api.post(`/measurement-templates/${id}/retire`, {}, newRequestKey());

/** 같은 내용의 제출은 성공할 때까지 요청키를 재사용한다(이중 클릭·재시도가 불변 레코드를 중복 생성하지 않게). */
export function useSubmitKey() {
  const ref = useRef<{ sig: string; key: string } | null>(null);

  return {
    keyFor: (sig: string) => {
      const cur = ref.current?.sig === sig ? ref.current : { sig, key: newRequestKey() };

      ref.current = cur;

      return cur.key;
    },
    done: () => { ref.current = null; },
  };
}
