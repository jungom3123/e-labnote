// 리디자인 비교판 로컬 서버. 의존성 없음: node redesign-board/serve.mjs → http://localhost:4600
// 127.0.0.1에만 열어 같은 PC에서만 볼 수 있다.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const site = resolve(here, "site");
// 글꼴은 앱이 이미 쓰는 Pretendard(OFL)를 frontend/node_modules에서 그대로 빌려 온다
const font = resolve(here, "../frontend/node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2");
const port = Number(process.env.PORT ?? 4600);

const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2",
};

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = path === "/fonts/pretendard.woff2" ? font : join(site, normalize(path === "/" ? "/index.html" : path));

  if (!file.startsWith(site) && file !== font) return void res.writeHead(403).end();

  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-cache" }).end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`리디자인 비교판: http://localhost:${port}`));
