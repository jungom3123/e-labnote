import { api, newRequestKey } from "../../api/client";

type ClipItem = { note_id: string; revision_no: number | null; lines: string[]; text: string; link: string };

type Clip = { format: "TEXT" | "IMAGE"; items: ClipItem[]; skipped: string[] };

export const noteUrl = (noteId: string, revisionId?: string) =>
  `${location.origin}/#/notes/${noteId}${revisionId ? `/revisions/${revisionId}` : ""}`;

/** 여러 노트 링크를 한 번에 복사한다. 링크는 접근권한을 주지 않는다(FR-015). */
export const copyLinks = (urls: string[]) => navigator.clipboard.writeText(urls.join("\n"));

/** 텍스트·이미지는 한 번에 1~20개 노트. 내용은 서버가 권한을 검사해 만들고 감사기록을 남긴다(D-20). 볼 수 없어 빠진 노트 수를 돌려준다. */
export async function copyNotes(noteIds: string[], format: "TEXT" | "IMAGE", revisionId?: string): Promise<{ copied: number; skipped: number }> {
  const clip = await api.post<Clip>("/notes/clipboard", { note_ids: noteIds, format, revision_id: revisionId ?? null }, newRequestKey());
  const text = clip.items.map((i) => `${i.text}\n링크: ${location.origin}/${i.link}`).join("\n\n");

  if (format === "TEXT") await navigator.clipboard.writeText(text);
  else await navigator.clipboard.write([new ClipboardItem({ "image/png": await render(text.split("\n")) })]);

  return { copied: clip.items.length, skipped: clip.skipped.length };
}

// 외부 라이브러리 없이 캔버스에 줄 단위로 그린다. 긴 줄은 폭에 맞춰 접는다.
function render(lines: string[]): Promise<Blob> {
  const width = 720, pad = 24, lineHeight = 22;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = '15px "Pretendard", "Noto Sans KR", sans-serif';
  ctx.font = font;
  const wrapped: string[] = [];

  for (const line of lines) {
    let current = "";

    for (const ch of line) {
      if (ctx.measureText(current + ch).width > width - pad * 2) { wrapped.push(current); current = ch; } else current += ch;
    }

    wrapped.push(current);
  }

  canvas.width = width;
  canvas.height = pad * 2 + wrapped.length * lineHeight;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#191f28";
  ctx.font = font;
  ctx.textBaseline = "top";
  wrapped.forEach((l, i) => ctx.fillText(l, pad, pad + i * lineHeight));

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("이미지를 만들지 못했습니다."))), "image/png"));
}

const toPng = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("이미지를 만들지 못했습니다."))), "image/png"));

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();

  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
  img.src = src;
});

// 계산된 스타일을 복제본에 인라인으로 옮긴다(SVG 안에서는 페이지 CSS가 적용되지 않는다)
function inlineStyles(from: Element, to: Element) {
  const cs = getComputedStyle(from);

  // SAFETY: from·to는 같은 구조의 복제 쌍이라 둘 다 요소다. HTML 표 요소는 모두 HTMLElement.
  (to as HTMLElement).style.cssText = Array.from(cs).map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";");
  [...from.children].forEach((c, i) => inlineStyles(c, to.children[i]));
}

/** 화면에 그려진 요소(본문 표)를 PNG로: 스타일을 인라인으로 옮긴 복제본 → SVG foreignObject → 캔버스(흰 바탕, 2배). 표는 Chromium에서만 확인했다. */
export async function elementToPng(el: HTMLElement): Promise<Blob> {
  // 표는 display:block이라 상자가 줄 너비다: 칸이 차지한 크기(tbody)로 자른다
  const box = (el instanceof HTMLTableElement ? el.tBodies[0] : null) ?? el;
  const { width, height } = box.getBoundingClientRect();
  const w = Math.ceil(width) + 1, h = Math.ceil(height) + 1, scale = 2; // +1: 겹친 테두리의 바깥 반쪽
  // SAFETY: HTMLElement의 cloneNode는 같은 종류의 요소를 돌려준다.
  const clone = el.cloneNode(true) as HTMLElement;

  inlineStyles(el, clone);
  clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  clone.style.margin = "0";
  clone.style.width = `${w}px`;
  clone.style.height = `${h}px`;
  clone.style.overflow = "visible"; // 화면의 가로 넘김(overflow-x: auto) 스크롤바가 그림에 그려지지 않게
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(clone)}</foreignObject></svg>`;
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const canvas = document.createElement("canvas");

  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  return toPng(canvas);
}

/** 같은 출처의 그림 주소(첨부 미리보기)를 PNG로: Image → 캔버스 */
export async function imageUrlToPng(url: string): Promise<Blob> {
  const img = await loadImage(url);
  const canvas = document.createElement("canvas");

  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d")!.drawImage(img, 0, 0);

  return toPng(canvas);
}

/** PNG 한 장을 클립보드에 쓴다 */
export const copyPng = (png: Blob) => navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
