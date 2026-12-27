import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "convex",
          include: ["convex/**/*.test.ts"],
          environment: "edge-runtime",
          server: { deps: { inline: ["@convex-dev/better-auth"] } },
        },
      },
      {
        test: {
          name: "node",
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
