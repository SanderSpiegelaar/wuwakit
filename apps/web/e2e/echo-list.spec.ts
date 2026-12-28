import { ok } from "node:assert/strict";
import { api, internal } from "../../../convex/_generated/api";
import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import { hashToken } from "../../../convex/devices";
import { setup } from "./account-backend";
import { expect, test } from "./fixtures";

function echo(index: number, level = 0) {
  return {
    instanceId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    echoId: 100,
    level,
    equippedBy: null,
    substats: [],
    locked: false,
    discarded: true,
  };
}

test("sync adds, retries, updates in place and keeps equal copies", async ({
  context,
  baseURL,
  page,
}) => {
  const { user, refreshAll } = await setup(context, baseURL);
  const token = await user.action(api.devices.pair, { deviceName: "desktop" });
  ok(token);
  const tokenHash = await hashToken(token);
  async function send(batchId: string, record: ReturnType<typeof echo>) {
    const result = await user.mutation(internal.sync.applyDiff, {
      batchId,
      tokenHash,
      changes: [{ kind: "echo", op: "upsert", id: record.instanceId, record }],
    });
    expect(result?.applied).toEqual([record.instanceId]);
    await refreshAll();
  }
  await page.goto("/echoes");
  await expect(
    page.getByRole("link", { name: "Devices page" })
  ).toHaveAttribute("href", "/devices");
  const rows = page.getByRole("row").filter({ hasText: "#100" });
  await send("first", echo(1));
  await expect(rows).toHaveCount(1);
  const first = await rows.elementHandle();
  await send("first", echo(1));
  await expect(rows).toHaveCount(1);
  await send("level", echo(1, 10));
  await expect(
    rows.getByRole("cell", { name: "Level 10", exact: true })
  ).toBeVisible();
  expect(await first.evaluate((node) => node.isConnected)).toBe(true);
  await send("copy", echo(2, 10));
  await expect(rows).toHaveCount(2);
});

test("3,000 live Echoes stay virtualized and keyboard reachable", async ({
  context,
  baseURL,
  page,
}) => {
  const { user, refreshAll } = await setup(context, baseURL);
  const last = await user.run(async (ctx) => {
    const id = await requireUserId(ctx);
    const ids = await Promise.all(
      Array.from({ length: 3000 }, (_, i) =>
        ctx.db.insert("echoes", accountRow(id, echo(i)))
      )
    );
    return ids.at(-1);
  });
  ok(last);
  await page.goto("/echoes");
  await expect(page.getByRole("table")).toHaveAttribute(
    "aria-rowcount",
    "3001",
    { timeout: 15_000 }
  );
  expect(await page.locator("tr").count()).toBeLessThan(100);
  const region = page.getByRole("region", { name: "Echo inventory" });
  await region.press("End");
  const row = page.locator('tr[aria-rowindex="3001"]');
  await expect(row).toBeInViewport();
  await user.run((ctx) => ctx.db.patch("echoes", last, { level: 25 }));
  await refreshAll();
  await expect(
    row.getByRole("cell", { name: "Level 25", exact: true })
  ).toBeInViewport();
  await expect(region).toBeFocused();
  await region.press("ArrowDown");
  await page.keyboard.press("End");
  const button = row.getByRole("button");
  await expect(button).toBeFocused();
  const top = await region.evaluate((node) => node.scrollTop);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "#100" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  expect(await region.evaluate((node) => node.scrollTop)).toBe(top);
  expect(await page.locator("tr").count()).toBeLessThan(100);
});
test("visitors can sign in to return to the bag", async ({ page }) => {
  await page.goto("/echoes");
  await expect(
    page.getByRole("main").getByRole("link", { name: "Sign in" })
  ).toHaveAttribute("href", "/sign-in?returnTo=%2Fechoes");
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("catalog names and icons follow the active publication", async ({
  context,
  baseURL,
  page,
}) => {
  const { user, refreshAll } = await setup(context, baseURL);
  const version = "4.0-1";
  const publication = await user.run(async (ctx) => {
    await ctx.db.insert(
      "echoes",
      accountRow(await requireUserId(ctx), {
        ...echo(1),
        sonataId: 2,
        equippedBy: 3,
        cost: 1,
        mainStat: { key: "atk_pct", value: 5 },
      })
    );
    await Promise.all(
      (
        [
          ["echo", 100, "Crownless"],
          ["sonata", 2, "Havoc Eclipse"],
          ["resonator", 3, "Rover"],
        ] as const
      ).map(([kind, gameId, name]) =>
        ctx.db.insert("gameEntities", {
          version,
          kind,
          gameId,
          slug: kind,
          payloadJson: JSON.stringify({
            entity: { names: { en: name }, assetKeys: ["icons/test.webp"] },
          }),
        })
      )
    );
    return ctx.db.insert("gameVersions", {
      version,
      isActive: true,
      releasedAt: 1,
      gameDataUrl: "",
      gameDataHash: "test",
    });
  });
  const src = "https://assets.example/4.0/icons/test.webp";
  await page.route(src, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>',
    })
  );
  await page.goto("/echoes");
  const row = page.locator('tr[aria-rowindex="2"]');
  await expect(row).toContainText("Crownless");
  await expect(row).not.toContainText("Havoc Eclipse");
  await expect(row).not.toContainText("Rover");
  await row.getByRole("button").click();
  await expect(
    page.getByText("Cost 1 · Sonata Havoc Eclipse · Owner Rover")
  ).toBeVisible();
  await page.getByText("Echo details").click();
  await expect(page.getByText("Catalog number · #100")).toBeVisible();
  await expect(page.getByText("Locked · No")).toBeVisible();
  await expect(page.getByText("Discarded · Yes")).toBeVisible();
  await expect(row).toContainText("ATK 5%");
  await expect(row.locator("img")).toHaveCount(0);
  await user.run((ctx) =>
    ctx.db.patch("gameVersions", publication, {
      gameDataUrl: "https://assets.example/4.0/bundle.json",
    })
  );
  await refreshAll();
  await expect(row.locator("img")).toHaveAttribute("src", src);
});
