import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { showError } from "../feedback/feedback";
import { LoadingButton } from "../feedback/LoadingButton";
import { saveAvatar } from "./Avatar";

const VIEW = 240; // 자르기 칸 한 변(CSS .avatar-crop와 같다)
const OUT = 128; // 저장하는 사진 한 변. 의견·사이드바 동그라미보다 넉넉하고 작게 저장된다

/**
 * 사진 자르기 창(T56): 끌거나 화살표로 옮기고 확대해서 동그라미 안을 고른 뒤 [저장].
 * 브라우저에서 128px로 줄이고 WebP(안 되면 JPEG)로 눌러 보낸다.
 */
export function AvatarCropDialog({ file, onClose }: { file: File; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState({ x: 0, y: 0 }); // 그림 왼쪽 위 자리(자르기 칸 기준)
  const [error, setError] = useState("");

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const i = new Image();
    let live = true; // 걷어낸 뒤(주소를 놓은 뒤) 오는 오류는 무시한다

    i.onload = () => {
      if (!live) return;

      const s = VIEW / Math.min(i.naturalWidth, i.naturalHeight);

      setImg(i);
      setAt({ x: (VIEW - i.naturalWidth * s) / 2, y: (VIEW - i.naturalHeight * s) / 2 });
    };

    i.onerror = () => { if (live) setError("이 파일은 사진으로 열 수 없어요."); };

    i.src = url;

    return () => { live = false; URL.revokeObjectURL(url); };
  }, [file]);

  const scale = img ? (VIEW / Math.min(img.naturalWidth, img.naturalHeight)) * zoom : 1;

  // 그림이 늘 칸을 다 덮게 자리를 가둔다
  const clamp = (p: { x: number; y: number }, s = scale) => img ? {
    x: Math.min(0, Math.max(VIEW - img.naturalWidth * s, p.x)),
    y: Math.min(0, Math.max(VIEW - img.naturalHeight * s, p.y)),
  } : p;

  function drag(e: PointerEvent<HTMLDivElement>) {
    const start = { x: e.clientX, y: e.clientY, at };
    const el = e.currentTarget;

    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => setAt(clamp({ x: start.at.x + m.clientX - start.x, y: start.at.y + m.clientY - start.y }));
    el.onpointerup = () => { el.onpointermove = null; };
  }

  function key(e: KeyboardEvent) {
    const by = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];

    if (!by) return;

    e.preventDefault();
    setAt(clamp({ x: at.x + by[0], y: at.y + by[1] }));
  }

  // 확대해도 칸 가운데가 그대로 남게
  function rezoom(z: number) {
    const next = scale * (z / zoom);
    const c = VIEW / 2;

    setZoom(z);
    setAt(clamp({ x: c - ((c - at.x) * next) / scale, y: c - ((c - at.y) * next) / scale }, next));
  }

  async function save() {
    const canvas = document.createElement("canvas");

    canvas.width = OUT;
    canvas.height = OUT;
    canvas.getContext("2d")!.drawImage(img!, -at.x / scale, -at.y / scale, VIEW / scale, VIEW / scale, 0, 0, OUT, OUT);
    const webp = canvas.toDataURL("image/webp", 0.85);

    try {
      await saveAvatar(webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85));
      dialog.current?.close();
    } catch (err) {
      setError(showError(err));
    }
  }

  return (
    <dialog ref={dialog} className="modal" aria-label="사진 자르기" onClose={onClose}
      // 화면 설정 창이 Esc를 받아 같이 닫히지 않게 여기서 멈춘다
      onKeyDown={(e) => { if (e.key === "Escape") e.stopPropagation(); }}>
      <div className="modal-body">
        <div className="avatar-crop" role="img" aria-label="자를 자리. 끌거나 화살표 키로 옮겨요." tabIndex={0} onPointerDown={drag} onKeyDown={key}>
          {img && <img src={img.src} alt="" draggable={false} style={{ transform: `translate(${at.x}px, ${at.y}px) scale(${scale})` }} />}
        </div>
        <label>확대 <input type="range" min={1} max={3} step={0.05} value={zoom} disabled={!img} onChange={(e) => rezoom(Number(e.target.value))} /></label>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="modal-foot">
        <button type="button" onClick={() => dialog.current?.close()}>취소</button>
        <LoadingButton className="primary" disabled={!img} onClick={save}>저장</LoadingButton>
      </div>
    </dialog>
  );
}
