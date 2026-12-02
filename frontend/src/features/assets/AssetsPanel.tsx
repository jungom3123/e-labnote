import { useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import { useTab } from "../workspace/Workspace";
import { showError } from "../feedback/feedback";
import { Dropzone } from "../feedback/Dropzone";
import { SkeletonRows } from "../feedback/Skeleton";
import { Hint } from "../nav/Hint";
import { SortTh, useSort } from "../table/sort";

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
export function AssetsPanel() {
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [loaded, setLoaded] = useState(false); // 첫 응답(성공·실패)이 왔는가. 2초 주기 읽기는 다시 읽기
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { sorted, sort, toggle } = useSort<AssetRow, "name">(assets, (a) => a.display_name);

  const reload = () => api.get<AssetRow[]>("/assets").then(
    (r) => { setAssets(r); setLoaded(true); },
    (err) => { setAssets([]); setLoaded(true); setError(showError(err)); },
  );

  useEffect(() => { reload(); }, []);

  // 검사·추출은 서버 작업으로 진행되므로 대기 중이면 주기적으로 갱신한다. 숨은 탭에서는 멈춘다(보일 때 따로 읽지는 않는다, A-98)
  const visible = useTab()?.visible ?? true;

  useEffect(() => {
    if (!visible) return;

    const t = setInterval(reload, 2000);

    return () => clearInterval(t);
  }, [visible]);

  // 실패하면 던진다: 파일 놓는 자리가 파일 이름과 함께 알린다
  async function upload(file: File) {
    setBusy(true);
    setError("");

    try {
      const { id } = await api.post<{ id: string }>("/assets/uploads", { filename: file.name, byte_size: file.size }, newRequestKey());
      await api.putBytes(`/assets/uploads/${id}/content`, file);
      await api.post(`/assets/uploads/${id}/complete`, {}, newRequestKey());
      await reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="원본 파일" className="panel">
      <h2>원본 파일 <Hint kind="info" id="hint-asset-file" text="PDF·DOCX·XLSX·CSV·TXT·PNG·JPEG, 50 MiB 이하" /></h2>
      <div className="field">
        <label htmlFor="asset-file" className="sr-only">파일 올리기</label>
        <Dropzone id="asset-file" accept=".pdf,.docx,.xlsx,.csv,.txt,.png,.jpg,.jpeg" busy={busy} describedBy="hint-asset-file" upload={upload} />
      </div>
      <div className="scroll-x sticky-head">
        <table className="data" aria-label="원본 파일">
          <thead>
            <tr>
              <SortTh k="name" sort={sort} onToggle={toggle} className="fill">파일 이름</SortTh>
              <th scope="col">버전</th><th scope="col">검사</th><th scope="col">추출</th>
              <th scope="col" className="row-act"><span className="sr-only">원본 내려받기</span></th>
            </tr>
          </thead>
          {!loaded ? <SkeletonRows cols={5} /> : (
          <tbody>
            {sorted.map((a) => (
              <tr key={a.id}>
                <td className="fill">{a.display_name}</td>
                <td>v{a.version_no}</td>
                <td>{SCAN.get(a.scan_state ?? "PENDING")}</td>
                <td>{EXTRACT.get(a.extraction_status ?? "NOT_REQUESTED")}</td>
                <td className="row-act">
                  {a.scan_state === "CLEAN" && <a href={`/api/v1/assets/${a.id}/versions/${a.version_id}/download`}>원본 내려받기</a>}
                </td>
              </tr>
            ))}
          </tbody>
          )}
        </table>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
