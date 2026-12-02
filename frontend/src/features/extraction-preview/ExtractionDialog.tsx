import { useEffect, useState } from "react";
import { api, newRequestKey } from "../../api/client";
import type { Draft, DraftResponse } from "../daily-notes/api";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { Skeleton, SkeletonLines } from "../feedback/Skeleton";

type Segment = { id: string; locator: string; text: string; cells?: string[] };

type Extraction = { asset_version_id: string; filename: string; version_no: number; status: string; kind: "TEXT" | "TABLE" | null; segments: Segment[] };

const STATUS = new Map(Object.entries({
  UNSUPPORTED: "이 형식은 추출을 지원하지 않아요. 원본은 그대로 보관되어 있어요.",
  FAILED: "추출에 실패했어요. 원본은 그대로 보관되어 있어요.",
  QUEUED: "아직 추출 중이에요. 잠시 뒤 다시 여세요.",
  NOT_AVAILABLE: "파일 검사가 끝나지 않았거나 격리된 원본이에요.",
}));

// FR-022: 첨부 추출 결과를 원문 위치와 함께 보고, 확인한 조각만 본문에 넣는다(자동 확정 없음).
export function ExtractionDialog(props: {
  draft: Draft;
  attachment: { asset_id: string; asset_version_id: string; filename: string };
  prepare: () => Promise<Draft | null>;
  onInserted: (res: DraftResponse) => void;
  onCancel: () => void;
}) {
  const [data, setData] = useState<Extraction | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [confirmed, setConfirmed] = useState(false);
  const [key] = useState(newRequestKey);
  const [error, setError] = useState("");
  const { attachment } = props;

  useEffect(() => {
    api.get<Extraction>(`/notes/${props.draft.note_id}/extractions/${attachment.asset_version_id}`)
      .then(setData, (e) => setError(showError(e)));
  }, [attachment.asset_version_id]);

  async function insert() {
    setError("");

    try {
      const latest = await props.prepare();

      if (!latest) return setError("초안 저장을 먼저 마치세요.");
      props.onInserted(await api.post<DraftResponse>(`/notes/${latest.note_id}/extraction-inserts`, {
        asset_version_id: attachment.asset_version_id, segment_ids: [...chosen], confirmed,
        expected_draft_version: latest.draft_version,
      }, key));
    } catch (e) {
      setError(showError(e));
    }
  }

  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);

    if (on) next.add(id); else next.delete(id);
    setChosen(next);
  };

  return (
    <div role="dialog" aria-label="추출 결과 확인" aria-modal="true" className="dialog">
      <strong>{attachment.filename}</strong>
      <a href={`/api/v1/assets/${attachment.asset_id}/versions/${attachment.asset_version_id}/download`}>
        원본 내려받아 비교하기(내려받기 권한 필요)
      </a>
      {!data && !error && <Skeleton><SkeletonLines /></Skeleton>}
      {data && data.status !== "SUCCEEDED" && <p role="status">{STATUS.get(data.status) ?? data.status}</p>}
      {data?.status === "SUCCEEDED" && (
        <fieldset className="listbox">
          <legend>추출 결과 · {data.segments.length}개 중 {chosen.size}개 선택</legend>
          {data.segments.map((s) => (
            <label key={s.id} className="check-label">
              <input type="checkbox" checked={chosen.has(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} />
              <small>{s.locator}</small>
              <span>{s.text}</span>
            </label>
          ))}
        </fieldset>
      )}
      {data?.status === "SUCCEEDED" && (
        <label><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> 고른 부분을 원문과 비교해 확인했어요</label>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <LoadingButton className="primary" disabled={!confirmed || !chosen.size} onClick={insert}>본문에 넣기</LoadingButton>
        <button onClick={props.onCancel}>닫기</button>
      </div>
    </div>
  );
}
