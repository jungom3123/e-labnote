import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 같은 출처 세션 쿠키를 위해 /api를 Django로 프록시한다.
export default defineConfig({
  plugins: [react()],
  // changeOrigin=false: Host를 유지해야 Django CSRF Origin 검사가 통과한다.
  server: { proxy: { "/api": { target: "http://127.0.0.1:8000", changeOrigin: false } } },
});
