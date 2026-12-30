import { defineConfig } from "@playwright/test";

const PORT = 8799;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // On GitHub, "github" shows what failed on the page of the run.
  reporter: process.env.CI ? [["list"], ["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
    // PW_CHANNEL=msedge (or chrome) runs the tests in a browser that is already installed.
    channel: process.env.PW_CHANNEL,
    // A name for this computer that browsers do not trust the way they trust localhost.
    launchOptions: { args: ["--host-resolver-rules=MAP phan.test 127.0.0.1"] },
  },
  webServer: {
    command: "tsx src/server/index.ts",
    url: `http://localhost:${PORT}/healthz`,
    env: { PORT: String(PORT), STATIC_DIR: "dist-e2e", DATA_DIR: "test-results/boards" },
    reuseExistingServer: false,
  },
});
