import { defineConfig } from "@playwright/test";

const preview = process.env.WORKERS_PREVIEW === "1";
const port = preview ? 18_787 : 13_000;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL },
  webServer: {
    command: preview
      ? `opennextjs-cloudflare preview --ip 127.0.0.1 --port ${port}`
      : `next dev --hostname 127.0.0.1 --port ${port}`,
    port,
    reuseExistingServer: false,
  },
});
