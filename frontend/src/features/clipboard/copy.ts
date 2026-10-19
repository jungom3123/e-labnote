import { api, newRequestKey } from "../../api/client";

type Clip = { note_id: string; format: "TEXT" | "IMAGE"; revision_no: number | null; lines: string[]; text: string; link: string };

export const noteUrl = (noteId: string, revisionId?: string) =>
  `${location.origin}/#/notes/${noteId}${revisionId ? `/revisions/${revisionId}` : ""}`;

/** 여러 노트 링크를 한 번에 복사한다. 링크는 접근권한을 주지 않는다(FR-015). */
export const copyLinks = (urls: string[]) => navigator.clipboard.writeText(urls.join("\n"));

/** 텍스트·이미지는 한 번에 노트 하나. 내용은 서버가 권한을 검사해 만들고 감사기록을 남긴다(D-20). */
export async function copyNote(noteId: string, format: "TEXT" | "IMAGE", revisionId?: string) {
  const clip = await api.post<Clip>("/notes/clipboard", { note_ids: [noteId], format, revision_id: revisionId ?? null }, newRequestKey());
  const text = `${clip.text}\n링크: ${location.origin}/${clip.link}`;

  if (format === "TEXT") return navigator.clipboard.writeText(text);
  const blob = await render(text.split("\n"));

  return navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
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
