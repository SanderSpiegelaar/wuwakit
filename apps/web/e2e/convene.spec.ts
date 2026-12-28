import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { requireUserId } from "../../../convex/auth";
import {
  initSync,
  parity_bundle,
} from "../../../crates/wuwa-wasm/pkg/wuwakit_wasm.js";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";

initSync({
  module: readFileSync(
    new URL(
      "../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
      import.meta.url
    )
  ),
});

test("signed out shows the account prompt", async ({ page }) => {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ body: "null", contentType: "application/json" })
  );
  await page.goto("/app/convene");
  await expect(page.getByText("Sign in to view your account.")).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
});

test("pool history follows coverage and confirmed banners", async ({
  page,
  context,
  baseURL,
}) => {
  const { user, refreshAll } = await setup(context, baseURL);
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  bundle.convene.pools = [
    {
      cardPoolType: 1,
      name: "Featured Resonator",
      itemKind: "resonator",
      guarantee: "fifty_fifty_then_featured",
      fiveStarPityPulls: 80,
      fourStarPityPulls: 10,
    },
    {
      cardPoolType: 2,
      name: "Weapon event",
      itemKind: "weapon",
      guarantee: "always_featured",
    },
  ];
  const body = JSON.stringify(bundle);
  const url = "https://assets.example/convene.json";
  await page.route(url, (route) =>
    route.fulfill({
      body,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
    })
  );
  const time = Date.UTC(2026, 11, 20);
  const names = [
    "Baizhi",
    "Yangyang",
    "Mortefi",
    "Jiyan",
    "Chixia",
    "Aalto",
    "Sanhua",
    "Danjin",
    "Yuanwu",
    "Taoqi",
  ];
  const id = await user.run(async (ctx) => {
    const userId = await requireUserId(ctx);
    await ctx.db.insert("gameVersions", {
      version: "4.0.0-1",
      isActive: true,
      releasedAt: 1,
      gameDataUrl: url,
      gameDataHash: createHash("sha256").update(body).digest("hex"),
    });
    const coverage = await ctx.db.insert("conveneCoverage", {
      userId,
      cardPoolType: 1,
      lastImportAt: time,
      lastImportOutcome: "complete",
    });
    await Promise.all(
      Array.from({ length: 105 }, (_, i) => {
        const pulledAt = time + Math.min(i - 95, 0) * 1000;
        return ctx.db.insert("convenePulls", {
          userId,
          cardPoolType: 1,
          pullHash: String(i).padStart(64, "0"),
          name: names[i - 95] ?? "Training Sword",
          resourceId: i + 1,
          qualityLevel: i === 98 ? 5 : 4,
          timeOrdinal: Math.max(0, i - 95),
          pulledAt,
          rawServerTime: new Date(pulledAt)
            .toISOString()
            .slice(0, 19)
            .replace("T", " "),
          serverRegion: "Asia",
        });
      })
    );
    return coverage;
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/app/convene");
  const main = page.getByRole("main");
  const answer = main.getByRole("region", { name: "Convene history" });
  await expect(answer).toContainText("6 pulls since the last 5‑star");
  await expect(main.getByText("Jiyan")).toBeHidden();
  await main.getByText("Pity limits").press("Enter");
  await expect(main.getByText("5-star cap · 80")).toBeVisible();
  await main.getByText("Last import").press("Enter");
  await main.getByText("Pull history").press("Enter");
  await expect(
    main.locator("summary").filter({ hasText: "Featured guarantee" })
  ).toContainText("Unknown");
  await expect(main.getByText("complete", { exact: true })).toBeVisible();
  await expect(
    main.getByText("20 Dec 2026 00:00:00 GMT", { exact: false })
  ).toBeVisible();
  expect((await main.locator("li span").allTextContents()).slice(-10)).toEqual(
    names
  );
  await expect(main).toContainText("Asia server time");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375
  );
  await main.getByRole("button", { name: "Older" }).press("Enter");
  await expect(main).toContainText("6–55 of 105");
  await main.getByRole("button", { name: "Newer" }).press("Enter");
  await user.run((ctx) =>
    ctx.db.insert("banners", {
      cardPoolType: 1,
      startsAt: time,
      startsBasis: "utc",
      endsAt: time + 1000,
      endsBasis: "utc",
      featuredIds: [99],
      patchVersion: "4.0.0-1",
      sourceUrl: "https://example.test/banner",
    })
  );
  await refreshAll();
  await expect(
    main.locator("summary").filter({ hasText: "Featured guarantee" })
  ).toContainText("No");
  await user.run((ctx) =>
    ctx.db.patch("conveneCoverage", id, {
      gapEndsAt: time,
      lastImportOutcome: "in_progress",
    })
  );
  await refreshAll();
  await expect(answer).toContainText("Import in progress.");
  await expect(answer).toContainText("At least 0 pulls since the last 5‑star");
  await expect(answer).toContainText("The exact count is unknown.");
  await expect(main.locator("li").nth(40)).toContainText("History gap");
  await expect(main.locator("li").nth(41)).toContainText("Baizhi");
  await user.run((ctx) =>
    ctx.db.patch("conveneCoverage", id, {
      gapEndsAt: time + 1,
      lastImportOutcome: "failed",
    })
  );
  await refreshAll();
  await expect(main).toContainText("failed");
  await expect(answer).toContainText("Older pulls are missing.");
  await expect(main.locator("li").last()).toContainText("History gap");
  await expect(
    main.locator("summary").filter({ hasText: "Featured guarantee" })
  ).toContainText("Unknown");
  const pool = main.getByRole("combobox", { name: "Convene banner" });
  await pool.press("w");
  await expect(main).toContainText("No history has synced for this banner.");
  await expect(main.getByText("Jiyan")).toHaveCount(0);
  await user.run(async (ctx) => {
    const userId = await requireUserId(ctx);
    await ctx.db.insert("conveneCoverage", {
      userId,
      cardPoolType: 2,
      lastImportAt: time,
      lastImportOutcome: "complete",
    });
    await ctx.db.insert("convenePulls", {
      userId,
      cardPoolType: 2,
      pullHash: "e".repeat(64),
      name: "Guardian Sword",
      resourceId: 1,
      qualityLevel: 3,
      timeOrdinal: 0,
      pulledAt: time,
      rawServerTime: "2026-12-20 00:00:00",
      serverRegion: "Asia",
    });
  });
  await refreshAll();
  await main.getByText("Pull history").press("Enter");
  await expect(main.getByText("Guardian Sword")).toBeVisible();
  await expect(answer).toContainText("At least 1 pull since the last 5‑star");
  await expect(answer).toContainText("The exact count is unknown.");
  await expect(answer).not.toContainText("Older pulls are missing.");
});

test("an empty import keeps the banner result and import status", async ({
  page,
  context,
  baseURL,
}) => {
  const { user } = await setup(context, baseURL);
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  const [pool] = bundle.convene.pools;
  if (!pool) {
    throw new Error("Missing banner fixture");
  }
  await publishBundle(
    user,
    page,
    "https://assets.example/empty.json",
    JSON.stringify(bundle),
    "4.0.0-1"
  );
  await user.run(async (ctx) => {
    await ctx.db.insert("conveneCoverage", {
      userId: await requireUserId(ctx),
      cardPoolType: pool.cardPoolType,
      lastImportAt: Date.UTC(2026, 11, 20),
      lastImportOutcome: "complete",
    });
  });
  await page.goto("/app/convene");
  await expect(page.getByText("No pulls yet")).toBeVisible();
  await expect(page.getByText("complete", { exact: true })).toBeVisible();
  await expect(
    page.locator("summary").filter({ hasText: "Featured guarantee" })
  ).toContainText("Unknown");
});
