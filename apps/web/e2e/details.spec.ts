import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { api } from "../../../convex/_generated/api";
import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { parity_bundle } from "./wasm";

const characterId = randomUUID();
const weaponId = randomUUID();
const echoId = randomUUID();
const backup = {
  schemaVersion: 7,
  gameDataVersion: "catalog-4.0",
  characters: [
    {
      id: characterId,
      catalogId: "1306",
      level: 90,
      sequence: 0,
      skillLevels: [9, 10, 10, 10, 10],
    },
  ],
  weapons: [
    {
      id: weaponId,
      catalogId: "21010046",
      level: 90,
      rank: 1,
      equippedBy: characterId,
    },
  ],
  echoes: [
    {
      id: echoId,
      equippedBy: characterId,
      name: "Nightmare: Aero Predator",
      sonata: "Crown of Valor",
      cost: 1,
      rarity: 5,
      level: 25,
      locked: false,
      mainStat: { key: "atkPercent", value: 18 },
      subStats: [],
    },
  ],
  equippedLoadouts: [{ characterId, weaponId, echoIds: [echoId] }],
};

test("complete a Tacet Lab import and compare Augusta's build", async ({
  page,
  context,
  baseURL,
}) => {
  const { user } = await setup(context, baseURL);
  await publishBundle(
    user,
    page,
    "https://assets.example/details.json",
    JSON.stringify({ ...JSON.parse(parity_bundle()), patch: "4.0" }),
    "4.0.0-1"
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ body: "null", contentType: "application/json" })
  );
  await page.goto("/app/import");
  await page.getByLabel("Import format").selectOption("tacetLab");
  await page.getByLabel("Choose a file").setInputFiles({
    name: "tacet.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Review gear").click();
  await button("Save in this browser").click();
  await page.getByRole("link", { name: "Open Builds" }).click();
  await page.getByLabel("Resonator", { exact: true }).selectOption("1306");
  await button("Check details").press("Enter");
  const review = button("Continue to review");
  await expect(review).toBeDisabled();
  async function capture(width: number) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(width);

    await page.screenshot({
      path: test.info().outputPath(`details-${width}.png`),
      fullPage: true,
      style:
        'nextjs-portal, input[aria-label$=" fixture"] { display: none !important; }',
    });
  }
  await page.getByRole("heading", { name: "Optional details" }).click();
  await capture(1440);
  await capture(768);
  await capture(390);
  await capture(320);
  const open = (text: string) =>
    page.locator("summary").filter({ hasText: text }).first().click();
  for (const [row, missing] of [
    ["Resonator", "1 missing"],
    ["Stat nodes", "10 missing"],
    ["Weapon", "1 missing"],
  ]) {
    // biome-ignore lint/performance/noAwaitInLoops: Check each closed row in order.
    await expect(
      page.locator("summary").filter({ hasText: row }).first()
    ).toContainText(missing as string);
  }
  await open("Resonator");
  await expect(page.getByLabel("Resonator level")).toHaveValue("90");
  await page.getByLabel("Resonator ascension").selectOption("6");
  await open("Stat nodes");
  await page.getByLabel("Stat node 1").selectOption("true");
  await review.click();
  await expect(page.locator("form").getByRole("alert")).toContainText(
    "Complete this group"
  );
  for (const select of await page
    .locator('select[name^="minorNodes."],select[name^="inherentSkills."]')
    .all()) {
    // biome-ignore lint/performance/noAwaitInLoops: Wait for the controlled form to reflect each choice.
    await select.selectOption("true");
  }
  await open("Weapon");
  await page.getByLabel("Weapon ascension").selectOption("6");
  await open("Nightmare: Aero Predator");
  await page.getByLabel("Echo slot").selectOption("1");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(320);
  await review.click();
  await expect(page.getByText("3 items will change.")).toBeVisible();
  await button("Save in this browser").click();
  await expect(
    page.getByRole("heading", { name: "Details saved" })
  ).toBeVisible();
  await button("Back to Builds").click();
  await expect(
    page.getByRole("heading", { name: "Same DPS for Augusta" })
  ).toBeVisible();
});

const echo = {
  instanceId: echoId,
  echoId: 6_000_164,
  cost: 1,
  rarity: 5,
  sonataId: 20,
  equippedBy: 1306,
  equippedSlot: 1,
};
const gear = {
  schemaVersion: 1,
  patch: "test",
  resonators: [{ resonatorId: 1306, level: 90 }],
  echoes: [{ ...echo, level: 25, mainStat: { key: "atk_pct", value: 18 } }],
  weapons: [],
};
async function load(page: Page, data: unknown) {
  await page.goto("/builds?resonator=1306");
  await page.getByLabel("Import fixture").setInputFiles({
    name: "gear.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
}
async function local(page: Page, baseURL?: string) {
  const context = page.context();
  const { user } = await setup(context, baseURL);
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  const row = bundle.echoTables.mainStats.find(
    (r) => r.cost === 1 && r.rarityStars === 5
  );
  if (!row) {
    throw new Error("Missing Echo curve");
  }
  bundle.echoTables.mainStats.push({ ...row, level: 0 });
  await publishBundle(
    user,
    context,
    "https://assets.example/edit.json",
    JSON.stringify(bundle),
    "4.0.0-1"
  );
  await context.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ body: "null", contentType: "application/json" })
  );
}
test("a Rust refusal and returning from review preserve the focused field", async ({
  page,
  baseURL,
}) => {
  await local(page, baseURL);
  await load(page, {
    ...gear,
    echoes: [{ ...echo, substats: [{ key: "crit_rate", value: 7 }] }],
  });
  await page.getByRole("button", { name: "Check details" }).click();
  await page.locator("summary").filter({ hasText: "Nightmare" }).click();
  const level = page.getByLabel("Echo level");
  await level.selectOption("0");
  const submit = page.getByRole("button", { name: "Continue to review" });
  await submit.click();
  const error = page.locator("form").getByRole("alert");
  await expect(error).toContainText("At most 0 slots");
  await expect(error).toBeFocused();
  await level.focus();
  await level.selectOption("25");
  await expect(level).toBeFocused();
  await expect(level).toBeVisible();
  await page.getByLabel("Main stat").selectOption("atk_pct");
  await level.selectOption("");
  await expect(submit).toBeDisabled();
  await level.selectOption("25");
  await expect(page.getByLabel("Main stat")).toHaveValue("");
  await submit.click();
  await expect(
    page.getByRole("button", { name: "Save in this browser" })
  ).toBeEnabled();
  await page.getByRole("button", { name: "Back to details" }).click();
  await page.locator("summary").filter({ hasText: "Stat nodes" }).click();
  const node = page.getByLabel("Stat node 1");
  await node.focus();
  await node.selectOption("true");
  await expect(node).toBeFocused();
  await expect(error).toHaveCount(0);
});

test("missing substats stay visible and another tab cannot replace the draft", async ({
  page,
  context,
  baseURL,
}) => {
  await local(page, baseURL);
  await load(page, gear);
  await page.getByRole("button", { name: "Check details" }).click();
  await page.locator("summary").filter({ hasText: "Substats missing" }).click();
  await expect(
    page.getByText(
      "Substats missing. Fix them in your backup and import again."
    )
  ).toBeVisible();
  await page
    .locator("summary")
    .filter({ hasText: "Resonator" })
    .first()
    .click();
  const field = page.getByLabel("Resonator ascension");
  await field.selectOption("6");
  const other = await context.newPage();
  await load(other, {
    ...gear,
    resonators: [{ resonatorId: 1306, level: 90, resonanceChain: 2 }],
  });
  await expect(page.getByText("Gear changed.")).toBeVisible();
  await expect(field).toHaveValue("6");
  await expect(
    page.getByRole("button", { name: "Continue to review" })
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Save in this browser" })
  ).toHaveCount(0);
});

test("synced details save to the account", async ({
  page,
  context,
  baseURL,
}) => {
  const { user } = await setup(context, baseURL);
  await publishBundle(
    user,
    context,
    "https://assets.example/synced.json",
    parity_bundle(),
    "4.0.0-1"
  );
  await user.mutation(api.account.applyImport, {
    reviewed: [],
    resonators: gear.resonators,
    echoes: gear.echoes,
    weapons: [],
  });
  await page.goto("/builds?resonator=1306");
  const check = page.getByRole("button", { name: "Check details" });
  await check.click();
  await page
    .locator("summary")
    .filter({ hasText: "Resonator" })
    .first()
    .click();
  await page.getByLabel("Resonator ascension").selectOption("6");
  await page.getByRole("button", { name: "Continue to review" }).click();
  await page.getByRole("button", { name: "Save to account" }).click();
  await expect(
    page.getByRole("heading", { name: "Details saved" })
  ).toBeVisible();
  expect(
    await user.run((ctx) => ctx.db.query("resonators").collect())
  ).toMatchObject([{ resonatorId: 1306, ascension: 6 }]);
});

test("a paired account explains why details cannot be edited", async ({
  page,
  context,
  baseURL,
}) => {
  const { user } = await setup(context, baseURL);
  await publishBundle(
    user,
    context,
    "https://assets.example/paired.json",
    parity_bundle(),
    "4.0.0-1"
  );
  await user.action(api.devices.pair, { deviceName: "Desktop" });
  await user.run(async (ctx) => {
    const owner = await requireUserId(ctx);
    await ctx.db.insert(
      "resonators",
      accountRow(owner, { resonatorId: 1306, level: 90 })
    );
    await ctx.db.insert("echoes", accountRow(owner, echo));
  });
  await page.goto("/builds?resonator=1306");
  const check = page.getByRole("button", { name: "Check details" });
  await expect(
    page.getByText("Only your paired desktop can update your account.", {
      exact: true,
    })
  ).toBeVisible();
  await expect(check).toHaveCount(0);
});

test("Gear changed replaces the save action if another tab writes during review", async ({
  page,
  context,
  baseURL,
}) => {
  await local(page, baseURL);
  await load(page, gear);
  await page.getByRole("button", { name: "Check details" }).click();
  await page
    .locator("summary")
    .filter({ hasText: "Resonator" })
    .first()
    .click();
  await page.getByLabel("Resonator ascension").selectOption("6");
  await page.getByRole("button", { name: "Continue to review" }).click();
  const save = page.getByRole("button", { name: "Save in this browser" });
  await expect(save).toBeEnabled();
  await load(await context.newPage(), {
    ...gear,
    resonators: [{ resonatorId: 1306, level: 90, resonanceChain: 2 }],
  });
  await expect(
    page.getByRole("heading", { name: "Gear changed" })
  ).toBeVisible();
  await expect(save).toHaveCount(0);
});
