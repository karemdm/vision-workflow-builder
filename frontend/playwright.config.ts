// Playwright configuration of the end-to-end smoke (frontend/e2e). It serves the built app (`vite build` writes it
// into the Python package) with `python -m vision_workflow_builder serve` on a free port and a fresh workspace, and
// runs the specs in Chromium only. E2E_PYTHON names the Python interpreter (default `python`, or `python3` outside
// Windows); E2E_PORT fixes the port.
import { rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const FRONTEND_ROOT = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = join(FRONTEND_ROOT, "..");
const WORKSPACE = join(FRONTEND_ROOT, ".e2e-workspace");

/**
 * Asks the system for a free TCP port on the loopback interface.
 * @returns The port.
 */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address !== null && typeof address === "object") {
          resolve(address.port);
        } else {
          reject(new Error("no port"));
        }
      });
    });
  });
}

// The config is read again by each worker: the first read picks the port and empties the workspace, and the
// workers inherit both through the environment.
if (process.env.E2E_PORT === undefined) {
  process.env.E2E_PORT = String(await freePort());
  rmSync(WORKSPACE, { recursive: true, force: true });
}
const port = process.env.E2E_PORT;
const python = process.env.E2E_PYTHON ?? (process.platform === "win32" ? "python" : "python3");
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  fullyParallel: false,
  workers: 1,
  forbidOnly: process.env.CI !== undefined,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI === undefined ? "list" : [["list"], ["html", { open: "never" }]],
  use: { baseURL, trace: "retain-on-failure", locale: "en-US" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `"${python}" -m vision_workflow_builder serve --port ${port} --workspace "${WORKSPACE}" --no-open`,
    cwd: REPO_ROOT,
    env: { PYTHONPATH: join(REPO_ROOT, "src"), PYTHONDONTWRITEBYTECODE: "1" },
    url: `${baseURL}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
