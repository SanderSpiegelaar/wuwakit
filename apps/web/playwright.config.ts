import { defineConfig } from "@playwright/test";

const preview = process.env.WORKERS_PREVIEW === "1";
const port = preview ? 18_787 : 13_000;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testIgnore:
    process.env.NEXT_PUBLIC_DESKTOP_PAIRING === "1"
      ? "**/devices-default.spec.ts"
      : "**/devices.spec.ts",
  use: { baseURL },
  // CI runners have few cores.
  ...(process.env.CI
    ? { workers: 1, timeout: 90_000, expect: { timeout: 20_000 } }
    : {}),
  webServer: {
    command: preview
      ? `opennextjs-cloudflare preview --ip 127.0.0.1 --port ${port}`
      : `next dev --hostname 127.0.0.1 --port ${port}`,
    port,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
