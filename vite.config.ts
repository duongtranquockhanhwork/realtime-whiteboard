import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/ws": { target: "ws://localhost:8787", ws: true } } },
  test: { include: ["tests/{unit,integration}/**/*.test.ts"] },
});
