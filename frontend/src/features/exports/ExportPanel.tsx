import { useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";

type ExportJob = {
  id: string;
  status: "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";
  label: string;
  complete: boolean;
  restrictions: { reason: string; display: string; revision: string }[];
  package_hash: string;
  error_code: string;
};

const FAIL: Record<string, string> = { PERMISSION_REVOKED: "권한이 회수되어 만들지 못했습니다." };

/** 노트·프로젝트 내보내기. 대상 버전은 요청 시점에 고정되고, 권한 없는 원본은 빠지며 제한 내용을 함께 보여준다. */
export function ExportPanel({ scopeType, scopeId }: { scopeType: "NOTE" | "PROJECT"; scopeId: string }) {
  const [attachments, setAttachments] = useState(false);
  const [history, setHistory] = useState(false);
  const [job, setJob] = useState<ExportJob | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!job || job.status === "SUCCEEDED" || job.status === "FAILED") return;
    const t = setTimeout(async () => setJob(await api.get<ExportJob>(`/exports/${job.id}`)), 1000);
    return () => clearTimeout(t);
  }, [job]);

  async function start() {
    setError("");
    try {
      const { id } = await api.post<{ id: string }>("/exports", {
        scope_type: scopeType, scope_id: scopeId, include_attachments: attachments, include_history: history,
      }, newRequestKey());
      setJob(await api.get<ExportJob>(`/exports/${id}`));
    } catch (e) {
      setError(e instanceof ApiError ? [e.message, ...Object.values(e.fields ?? {})].join(" ") : String(e));
    }
  }

  return (
    <section aria-label="내보내기" style={{ border: "1px solid #ddd", padding: 8, display: "grid", gap: 6 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>내보내기</h2>
      <div style={{ display: "flex", gap: 12 }}>
        <label><input type="checkbox" checked={attachments} onChange={(e) => setAttachments(e.target.checked)} /> 원본 첨부 포함</label>
        <label><input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} /> 이력 포함</label>
        <button onClick={start}>내보내기 만들기</button>
      </div>
      {job && (
        <p role="status" style={{ margin: 0 }}>
          {job.status === "SUCCEEDED" ? `${job.label} · 준비됨` : job.status === "FAILED" ? FAIL[job.error_code] ?? "실패했습니다." : "만드는 중…"}
        </p>
      )}
      {job?.status === "SUCCEEDED" && (
        <>
          {job.restrictions.length > 0 && (
            <ul aria-label="제외된 항목">
              {job.restrictions.map((r, i) => <li key={i}>{r.revision}: {r.display} — 원본 내려받기 권한 없음</li>)}
            </ul>
          )}
          <a href={`/api/v1/exports/${job.id}/download`}>패키지 내려받기</a>
          <span style={{ fontSize: 12 }}>패키지 지문 sha256 {job.package_hash.slice(0, 16)}…</span>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
