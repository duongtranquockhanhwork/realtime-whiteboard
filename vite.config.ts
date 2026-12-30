import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { finishBuild } from "./vite.plugins.ts";

export default defineConfig({
  plugins: [react(), finishBuild()],
  server: { proxy: { "/ws": { target: "ws://localhost:8787", ws: true } } },
  test: { include: ["tests/{unit,integration}/**/*.test.ts"] },
});
