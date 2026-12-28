import { defineConfig } from "vitest/config";

// Our CI runner has about two cores per job.
const testTimeout = process.env.CI ? 30_000 : 5000;

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "convex",
          // Files share modules, so no `vi.mock` here, and tests must undo their stubs and timers.
          isolate: false,
          testTimeout,
          include: ["convex/**/*.test.ts"],
          environment: "edge-runtime",
          server: { deps: { inline: ["@convex-dev/better-auth"] } },
        },
      },
      {
        test: {
          name: "node",
          testTimeout,
          include: [
            "{apps,packages,scripts}/**/*.test.ts",
            "crates/wuwa-wasm/tests/parity/*.test.ts",
          ],
          exclude: ["**/node_modules/**"],
        },
      },
    ],
  },
});
