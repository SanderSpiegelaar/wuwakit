import { ok } from "node:assert/strict";
import { requireUserId } from "../../../convex/auth";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import content from "../../../scripts/ingest/content/yields.json" with {
  type: "json",
};
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { parity_bundle } from "./wasm";

const version = "4.0.0-1";
const path = "/app/farming";
const material = 43_020_043;

// Keep the parity fixture's upgrade quantities, but price them with the historical drops.
function bundleWithDrops() {
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  const [step] = bundle.upgradeCosts.steps;
  const [activity] = bundle.yields;
  ok(step && activity);
  bundle.yields = content.samples.map(
    ({ activityId, patch, sampleSize, sol3Phase, drops, source }) => ({
      activityId,
      patch,
      sampleSize,
      sol3Phase,
      waveplatesPerRun: activity.waveplatesPerRun,
      drops: drops.map((drop) => ({ ...drop, source })),
    })
  );
  const names = new Map([
    [2, "Shell Credits"],
    [material, "Waveworn Residue 235"],
  ]);
  const ids = new Set(
    bundle.yields.flatMap((y) => y.drops.map((d) => d.itemId))
  );
  for (const id of ids) {
    const name = names.get(id) ?? `Item ${id}`;
    bundle.entities.items.push({
      id,
      entity: {
        slug: `item-${id}`,
        names: { en: name },
        assetKeys: [],
        effects: [],
      },
      acquisition: { kind: "waveplates" },
    });
  }
  bundle.upgradeCosts.steps.push({
    ...step,
    target: { kind: "forte", resonatorId: 1204, forte: "normal", toLevel: 10 },
  });
  step.materials = step.materials.map((m) => ({ ...m, itemId: material }));
  step.materials.push({ itemId: 6, quantity: 1 });
  return JSON.stringify(bundle);
}
const gear = {
  ...account,
  resonators: account.resonators.map((r) => ({
    ...r,
    forte: { ...r.forte, normal: 9 },
  })),
};

test("synced balances reprice upgrades, including zero and unknown", async ({
  page,
  baseURL,
}) => {
  const { user, refreshAll } = await setup(page.context(), baseURL);
  await publishBundle(
    user,
    page,
    "https://assets.example/farm.json",
    bundleWithDrops(),
    version
  );
  const [first] = await user.run(async (ctx) => {
    const userId = await requireUserId(ctx);
    const fields = { userId, updatedAt: Date.now() };
    await ctx.db.insert("gameEntities", {
      version,
      kind: "item",
      gameId: material,
      slug: "residue",
      payloadJson: "{}",
    });
    await Promise.all(
      gear.weapons.map((w) => ctx.db.insert("weapons", { ...w, ...fields }))
    );
    return Promise.all(
      gear.resonators.map((r) =>
        ctx.db.insert("resonators", { ...r, ...fields })
      )
    );
  });
  ok(first);
  await page.goto(path);
  const cost = (amount: number) =>
    page.getByText(`Estimated cost · ${amount} Waveplates`, { exact: true });
  await expect(cost(320)).toBeVisible();
  await expect(page.getByText("Data Gathering community")).toContainText(
    "550 runs · patches 2.1-2.5"
  );
  await page.getByText("Missing data").click();
  await expect(page.getByText("No drop rates for 12 Gem.")).toBeVisible();
  await page
    .getByRole("combobox", { name: "Material" })
    .selectOption(String(material));
  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320
  );
  const input = page.getByLabel("Quantity on hand");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await input.fill("-1");
  await expect(save).toBeDisabled();
  await expect(page.getByText("Enter a whole number from")).toBeVisible();
  await input.fill("6");
  await save.click();
  await expect(cost(160)).toBeVisible();
  await input.fill("12");
  await save.click();
  await expect(cost(0)).toBeVisible();
  await expect(page.getByText("No Waveplates needed")).toBeVisible();
  await input.fill("0");
  await save.click();
  await expect(cost(320)).toBeVisible();
  await expect(input).toHaveValue("0");
  await expect(page.getByText("Saved · 0")).toBeVisible();
  await input.fill("6");
  await save.click();
  await expect(cost(160)).toBeVisible();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(input).toHaveValue("");
  await expect(page.getByText("Saved · Unknown")).toBeVisible();
  await expect(cost(320)).toBeVisible();
  await page.getByLabel("Days", { exact: true }).fill("1.5");
  await expect(cost(320)).toHaveCount(0);
  await page.getByLabel("Days", { exact: true }).fill("2");
  await page.getByLabel("Waveplates per day").fill("200");
  await expect(page.getByText("80 unassigned")).toBeVisible();
  await expect(page.getByText("Day 3")).toHaveCount(0);
  await user.run(async (ctx) => {
    const r = await ctx.db.get(first);
    ok(r?.forte);
    await ctx.db.patch(first, { forte: { ...r.forte, normal: 10 } });
  });
  await refreshAll();
  await expect(
    page.getByText("No upgrades with a known Waveplate cost to compare.")
  ).toBeVisible();
  await expect(cost(320)).toHaveCount(0);
});

test("signed-out gear uses unknown balances", async ({ page, baseURL }) => {
  const { user } = await setup(page.context(), baseURL);
  await publishBundle(
    user,
    page,
    "https://assets.example/farm.json",
    bundleWithDrops(),
    version
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ json: null })
  );
  await page.goto(path);
  await page.getByLabel("Import fixture").setInputFiles({
    name: "account.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(gear)),
  });
  await expect(page.getByText("Estimated cost · 320 Waveplates")).toBeVisible();
  await expect(page.getByText("All balances are unknown")).toBeVisible();
  await expect(page.getByLabel("Quantity on hand")).toHaveCount(0);
  await expect(
    page.getByText("Also needed at no Waveplate cost")
  ).toBeVisible();
});
