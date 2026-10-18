import { defineConfig } from "vitest/config";

// 단위 시험만. tests/e2e는 Playwright가 맡는다.
export default defineConfig({ test: { include: ["src/**/*.test.ts"] } });
