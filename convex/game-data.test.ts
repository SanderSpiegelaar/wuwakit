/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.{ts,js}");
const bundle = {
  version: "4.0.8-1",
  gameDataUrl: "https://example.com/game.json",
  gameDataHash: "bundle-hash",
};
const inactive = { ...bundle, releasedAt: 1000, isActive: false };

test("activeVersion returns null before the first publication", async () => {
  debugger;
  const t = convexTest(schema, modules);
  expect(await t.query(api.gameData.activeVersion, {})).toBeNull();
});

test("activeVersion returns null when all versions are inactive", async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("gameVersions", inactive);
    await ctx.db.insert("gameVersions", { ...inactive, version: "4.0.8-2" });
  });
  expect(await t.query(api.gameData.activeVersion, {})).toBeNull();
});

test.each([
  {},
  {
    manifestUrl: "https://example.com/manifest.json",
    manifestHash: "manifest-hash",
  },
])(
  "activeVersion exposes only public fields with manifest data %j",
  async (manifest) => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("gameVersions", { ...inactive, version: "4.0.8-2" });
      await ctx.db.insert("gameVersions", {
        ...inactive,
        ...manifest,
        isActive: true,
      });
    });
    expect(await t.query(api.gameData.activeVersion, {})).toStrictEqual({
      ...bundle,
      ...manifest,
    });
  }
);
