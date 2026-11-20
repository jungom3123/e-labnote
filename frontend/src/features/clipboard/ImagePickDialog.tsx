import { useEffect, useRef, useState } from "react";
import { LoadingButton } from "../feedback/LoadingButton";

export type CopyImage = { label: string; png: Blob }; // label: "표 1", "이미지 1"

/** 이미지 복사에서 표·이미지 여럿 중 하나를 고르는 창. 열 때만 그린다(showModal은 마운트 때). */
export function ImagePickDialog({ images, onCopy, onClose }: { images: CopyImage[]; onCopy: (png: Blob) => Promise<void>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState(0);
  const [urls, setUrls] = useState<string[]>([]);

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  // 만들기와 해제를 한 effect에: StrictMode가 정리를 미리 돌려도 새 주소로 다시 만든다
  useEffect(() => {
    const made = images.map((i) => URL.createObjectURL(i.png));

    setUrls(made);

    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [images]);

  return (
    <dialog ref={dialog} className="modal image-pick" aria-label="이미지 복사" onClose={onClose}>
      <div className="modal-body">
        {images.map((img, i) => (
          <label key={img.label}>
            <input type="radio" name="copy-image" checked={picked === i} onChange={() => setPicked(i)} />
            <figure>
              <figcaption>{img.label}</figcaption>
              <img alt="" src={urls[i]} />
            </figure>
          </label>
        ))}
      </div>
      <div className="modal-foot">
        <button type="button" onClick={() => dialog.current?.close()}>취소</button>
        <LoadingButton className="primary" onClick={async () => { await onCopy(images[picked].png); dialog.current?.close(); }}>복사</LoadingButton>
      </div>
    </dialog>
  );
}
