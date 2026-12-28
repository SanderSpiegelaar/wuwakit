import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { parity_bundle } from "./wasm";

test("Echo detail follows the next slot as level data changes", async ({
  page,
  context,
  baseURL,
}) => {
  const { user, refreshAll } = await setup(context, baseURL);
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  bundle.upgradeCosts.expItems.push({
    itemId: 6,
    kind: "echo",
    expPerItem: 1000,
    shellCreditsPerItem: 100,
  });
  const version = "4.0.0-1";
  await publishBundle(
    user,
    page,
    "https://assets.example/parity.json",
    JSON.stringify(bundle),
    version
  );
  const id = await user.run(async (ctx) => {
    await ctx.db.insert("gameEntities", {
      version,
      kind: "echo",
      gameId: 6_000_164,
      slug: "aero-predator",
      payloadJson: JSON.stringify(bundle.entities.echoes[0]),
    });
    return ctx.db.insert(
      "echoes",
      accountRow(await requireUserId(ctx), {
        instanceId: "00000000-0000-4000-8000-000000000001",
        echoId: 6_000_164,
        rarity: 5,
        level: 20,
        cost: 1,
        equippedBy: null,
        mainStat: { key: "atk_pct", value: 18 },
        substats: [
          { key: "crit_rate", value: 10.5 },
          { key: "energy_regen", value: 10 },
          { key: "atk_pct", value: 7.9 },
        ],
      })
    );
  });
  await page.addInitScript(() => {
    let fail = true;
    window.Worker = class extends Worker {
      constructor(url: URL | string, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", ({ data }) => {
          if (fail && data?.value?.nextTune) {
            fail = false;
            Object.assign(data, {
              type: "HANDLER",
              name: "throw",
              value: { isError: false, value: "Read failed" },
            });
          }
        });
      }
    };
  });
  await page.goto("/echoes");
  await expect(page.getByText("Game data · Patch 4.0.0-1")).toBeVisible();
  await page.getByRole("region", { name: "Echo inventory" }).press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Tuning chances unavailable.")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Slot 4 is ready to tune.")).toBeVisible();
  await expect(
    page.getByText("10 Premium Tuners and 2,000 Shell Credits")
  ).toBeVisible();
  await expect(page.getByText("10% for Crit. DMG")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 960 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320
  );
  await page.getByText("Chances for slot 4").press("Enter");
  await expect(
    page.getByRole("link", { name: "Echo tuning calculator" })
  ).toHaveAttribute("href", "/tools/echo-tuning-calculator");
  await user.run((ctx) => ctx.db.patch("echoes", id, { level: 15 }));
  await refreshAll();
  await expect(page.getByText("Slot 4 opens at +20.")).toBeVisible();
  await expect(
    page.getByText("Estimated 9,000 Echo EXP and 2,900 Shell Credits", {
      exact: false,
    })
  ).toBeVisible();
  await user.run((ctx) => ctx.db.patch("echoes", id, { level: undefined }));
  await refreshAll();
  await expect(
    page.getByText("We need this Echo’s level to calculate a chance.")
  ).toBeVisible();
  await expect(page.getByText("10% for Crit. DMG")).toHaveCount(0);
});
