import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/** Vite and Vitest configuration of the frontend. */
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../src/vision_workflow_builder/web/static/app",
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8765",
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    testTimeout: 20000,
    pool: "threads",
    maxWorkers: "50%",
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.d.ts"],
      reporter: ["text-summary", "text", "lcov"],
      thresholds: { lines: 80, branches: 80, functions: 80, statements: 80 },
    },
  },
});
