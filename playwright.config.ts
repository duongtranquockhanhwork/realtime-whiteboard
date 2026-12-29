import { defineConfig } from "@playwright/test";

const PORT = 8799;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1280, height: 800 }, trace: "retain-on-failure" },
  webServer: {
    command: "tsx src/server/index.ts",
    url: `http://localhost:${PORT}/healthz`,
    env: { PORT: String(PORT), STATIC_DIR: "dist-e2e", DATA_DIR: "test-results/boards" },
    reuseExistingServer: false,
  },
});
