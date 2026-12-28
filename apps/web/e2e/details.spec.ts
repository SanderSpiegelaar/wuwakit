import { randomUUID } from "node:crypto";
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
    page.getByRole("heading", { name: "Same DPS for Augusta" })
  ).toBeVisible();
});
