import { defineConfig } from "@playwright/test";

const planner = !!process.env.PLANNER_LOG_DIR;
const plannerTimeout = planner ? 180_000 : 90_000;
const preview = process.env.WORKERS_PREVIEW === "1";
const port = preview ? 18_787 : 13_000;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: planner ? "**/planner-acceptance.spec.ts" : undefined,
  testIgnore: planner
    ? []
    : [
        "**/planner-acceptance.spec.ts",
        process.env.NEXT_PUBLIC_DESKTOP_PAIRING === "1"
          ? "**/devices-default.spec.ts"
          : "**/devices.spec.ts",
      ],
  use: { baseURL: planner ? "http://127.0.0.1:13320" : baseURL },
  // The acceptance flow visits the whole dashboard twice on a cold backend.
  ...(planner || process.env.CI
    ? { workers: 1, timeout: plannerTimeout, expect: { timeout: 20_000 } }
    : {}),
  webServer: planner
    ? undefined
    : {
        command: preview
          ? `opennextjs-cloudflare preview --ip 127.0.0.1 --port ${port}`
          : `next dev --hostname 127.0.0.1 --port ${port}`,
        port,
        reuseExistingServer: false,
        timeout: 180_000,
      },
});
