import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  use: { baseURL: "http://localhost:5173" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  workers: 1,
  webServer: [
    { command: "node tests/e2e/start-backend.mjs", url: "http://127.0.0.1:8000/api/v1/auth/csrf", reuseExistingServer: false },
    { command: "npx vite --port 5173 --strictPort", url: "http://localhost:5173", reuseExistingServer: false },
  ],
});
