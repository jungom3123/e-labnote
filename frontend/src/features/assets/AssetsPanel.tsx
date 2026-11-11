import { ChangeEvent, useEffect, useState } from "react";
import { api, ApiError, newRequestKey } from "../../api/client";
import { useTab } from "../workspace/Workspace";

type AssetRow = {
  id: string;
  display_name: string;
  version_id?: string;
  version_no?: number;
  scan_state?: "PENDING" | "CLEAN" | "QUARANTINED" | "FAILED";
  extraction_status?: string;
};

const SCAN = new Map(Object.entries({ PENDING: "검사 대기", CLEAN: "검사 통과", QUARANTINED: "격리됨", FAILED: "검사 실패" }));

const EXTRACT = new Map(Object.entries({
  NOT_REQUESTED: "추출 없음", QUEUED: "추출 대기", SUCCEEDED: "추출 완료", FAILED: "추출 실패", UNSUPPORTED: "추출 미지원",
}));

/** 원본 업로드: 세션 생성 → 격리 영역에 바이트 전송 → 서버 길이·해시 확인. 검사 통과 전에는 열 수 없다. */
export function AssetsPanel({ collectionId }: { collectionId: string }) {
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const reload = () => api.get<AssetRow[]>(`/assets?collection_id=${collectionId}`).then(
    setAssets,
    (err) => { setAssets([]); setError(err instanceof ApiError ? err.message : "목록을 불러오지 못했습니다."); },
  );

  useEffect(() => { reload(); }, [collectionId]);

  // 검사·추출은 서버 작업으로 진행되므로 대기 중이면 주기적으로 갱신한다. 숨은 탭에서는 멈춘다(보일 때 따로 읽지는 않는다, A-98)
  const visible = useTab()?.visible ?? true;

  useEffect(() => {
    if (!visible) return;

    const t = setInterval(reload, 2000);

    return () => clearInterval(t);
  }, [collectionId, visible]);

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";

    if (!file) return;
    setBusy(true);
    setError("");

    try {
      const { id } = await api.post<{ id: string }>("/assets/uploads", { collection_id: collectionId, filename: file.name, byte_size: file.size }, newRequestKey());
      await api.putBytes(`/assets/uploads/${id}/content`, file);
      await api.post(`/assets/uploads/${id}/complete`, {}, newRequestKey());
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "업로드에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="원본 파일" className="panel">
      <h2>원본 파일</h2>
      <label>
        파일 올리기 (PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하)
        <input type="file" onChange={upload} disabled={busy} accept=".pdf,.docx,.xlsx,.csv,.txt,.png,.jpg,.jpeg" />
      </label>
      <ul>
        {assets.map((a) => (
          <li key={a.id}>
            {a.display_name} (v{a.version_no}) · {SCAN.get(a.scan_state ?? "PENDING")} · {EXTRACT.get(a.extraction_status ?? "NOT_REQUESTED")}
            {a.scan_state === "CLEAN" && (
              <> · <a href={`/api/v1/assets/${a.id}/versions/${a.version_id}/download`}>원본 내려받기</a></>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
