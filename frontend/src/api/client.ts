// 같은 출처 세션 + CSRF. 장기 토큰을 브라우저 저장소에 두지 않는다.
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) {
    super(message);
  }
}

function csrfToken(): string {
  return document.cookie.split("; ").find((c) => c.startsWith("csrftoken="))?.slice("csrftoken=".length) ?? "";
}

async function request<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
  if (method !== "GET" && !csrfToken()) await fetch("/api/v1/auth/csrf", { credentials: "same-origin" });
  const res = await fetch(`/api/v1${path}`, {
    method,
    credentials: "same-origin",
    headers: method === "GET" ? extra : { "Content-Type": "application/json", "X-CSRFToken": csrfToken(), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204 || res.status === 202) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(res.status, e?.code ?? "UNKNOWN", e?.message ?? "요청을 처리할 수 없습니다.", e?.fields);
  }
  return json.data as T;
}

// 변경 명령은 요청키를 붙인다. 응답 유실 후 재시도는 같은 키를 다시 쓴다.
export const newRequestKey = () => crypto.randomUUID();

const keyed = (key?: string): Record<string, string> => (key ? { "Idempotency-Key": key } : {});

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown, key?: string) => request<T>("POST", path, body ?? {}, keyed(key)),
  put: <T>(path: string, body: unknown, key: string) => request<T>("PUT", path, body, keyed(key)),
  patch: <T>(path: string, body: unknown, key: string, extra: Record<string, string> = {}) =>
    request<T>("PATCH", path, body, { ...keyed(key), ...extra }),
  del: <T>(path: string, key: string) => request<T>("DELETE", path, undefined, keyed(key)),
  // 원시 바이트 전송(업로드). JSON 본문이 아니다.
  putBytes: async (path: string, data: Blob) => {
    const res = await fetch(`/api/v1${path}`, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/octet-stream", "X-CSRFToken": csrfToken() },
      body: data,
    });
    if (!res.ok) {
      const e = (await res.json().catch(() => null))?.error;
      throw new ApiError(res.status, e?.code ?? "UNKNOWN", e?.message ?? "업로드에 실패했습니다.", e?.fields);
    }
  },
};
