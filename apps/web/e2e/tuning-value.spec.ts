import { ok } from "node:assert/strict";
import { internal } from "../../../convex/_generated/api";
import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import type { WosDocument } from "../../../packages/shared-types/src/generated/WosDocument";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { parity_bundle } from "./wasm";

test("the latest synced roll replaces both build chances and costs", async ({
  page,
  context,
  baseURL,
}) => {
  const { user, refreshAll } = await setup(context, baseURL);
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  const version = "4.0.0-1";
  await publishBundle(
    user,
    page,
    "https://assets.example/tune.json",
    parity_bundle(),
    version
  );
  const [first, second] = (account as WosDocument).echoes;
  ok(first && second);
  await user.run(async (ctx) => {
    const owner = await requireUserId(ctx);
    await ctx.db.insert("gameEntities", {
      version,
      kind: "echo",
      gameId: first.echoId,
      slug: "echo",
      payloadJson: JSON.stringify(bundle.entities.echoes[0]),
    });
    await Promise.all(
      account.resonators.map((r) =>
        ctx.db.insert("resonators", accountRow(owner, r))
      )
    );
    await Promise.all(
      account.weapons.map((w) => ctx.db.insert("weapons", accountRow(owner, w)))
    );
    await ctx.db.insert("echoes", accountRow(owner, first));
    await ctx.db.insert("echoes", accountRow(owner, second));
    // Fill a competing five-piece build so the last roll changes the best fit.
    await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        ctx.db.insert(
          "echoes",
          accountRow(owner, {
            ...first,
            instanceId: `00000000-0000-4000-8000-00000000001${i}`,
            substats: [
              ...(first.substats ?? []),
              { key: "hp_flat" as const, value: 7 },
            ],
          })
        )
      )
    );
    await ctx.db.insert("syncTokens", {
      userId: owner,
      tokenHash: "fixture",
      deviceName: "desktop",
      createdAt: 1,
    });
  });
  await page.goto("/echoes");
  const row = page.locator('tr[aria-rowindex="3"]');
  await expect(row).toContainText("Chance of a better build for Verina");
  await expect(row).toContainText("30 Premium Tuners");
  await expect(row).toContainText("10.9% estimate");
  await row.getByRole("button").click();
  await expect(page.getByText("Chances for slot 3")).toBeVisible();
  for (const width of [1440, 768, 390, 320]) {
    // biome-ignore lint/performance/noAwaitInLoops: Resize a single page in order.
    await page.setViewportSize({ width, height: 1050 });
    await page.screenshot({
      path: test.info().outputPath(`tuning-value-${width}.png`),
      fullPage: true,
      style: 'nextjs-portal, [aria-label="Import fixture"] { display: none }',
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(width);
  }
  const rolls = [
    ...(second.substats ?? []),
    { key: "crit_rate" as const, value: 7 },
  ];
  const sync = async (batchId: string, substats: typeof rolls) => {
    const record = { ...second, substats };
    const result = await user.mutation(internal.sync.applyDiff, {
      batchId,
      tokenHash: "fixture",
      changes: [{ kind: "echo", op: "upsert", id: second.instanceId, record }],
    });
    expect(result?.applied).toEqual([second.instanceId]);
    await refreshAll();
  };
  await sync("third", rolls);
  await sync("fourth", [...rolls, { key: "crit_dmg", value: 7 }]);
  await expect(page.getByText("Chances for slot 5")).toBeVisible();
  await expect(row).toContainText("Chance of a better build for Augusta");
  await expect(row).toContainText("All remaining slots · 13.9% exact");
  await expect(row).not.toContainText("20 Premium Tuners");
  await expect(row).not.toContainText("30 Premium Tuners");
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Sort by").selectOption("tuning");
  await page
    .getByRole("combobox", { name: "All remaining slots", exact: true })
    .selectOption("positive");
  await expect
    .poll(() => new URL(page.url()).searchParams.get("sort"))
    .toBe("tuning");
  await expect
    .poll(() => new URL(page.url()).searchParams.get("tuning"))
    .toBe("positive");
});
