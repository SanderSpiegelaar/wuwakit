import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import { setup } from "./account-backend";
import { expect, test } from "./fixtures";

const unknownQuery = /unknown=yes/u;
function echo(index: number) {
  return {
    instanceId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    echoId: 1000 + index,
    level: index % 20,
    sonataId: 2,
    equippedBy: null,
    mainStat: { key: "atk_pct" as const, value: 5 },
    substats: [{ key: "crit_rate" as const, value: 6 }],
  };
}

test("copied filters reopen on a narrow screen", async ({
  page,
  context,
  baseURL,
}) => {
  const { user } = await setup(context, baseURL);
  await user.run(async (ctx) => {
    const id = await requireUserId(ctx);
    await Promise.all(
      [1, 2].map((i) => ctx.db.insert("echoes", accountRow(id, echo(i))))
    );
  });
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto("/echoes?level=1oops&owner=xyz");
  const table = page.getByRole("table");
  await expect(table).toHaveAttribute("aria-rowcount", "3");
  await page.getByText("#1001", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "#1001" })).toBeFocused();
  const rate = page.locator("p").filter({ hasText: "CRIT RATE" });
  await expect(rate).toBeVisible();
  await expect(rate).toHaveText("CRIT RATE 6%");
  await page.getByText("Echo details").click();
  await expect(page.getByText("Locked · Unknown")).toBeVisible();
  await page.getByRole("button", { name: "Back to Echoes" }).click();
  await expect(page.locator("tr:focus-within")).toContainText("#1001");
  await page.getByRole("button", { name: "Filters" }).click();
  const search = page.getByRole("searchbox");
  await search.click();
  await search.pressSequentially("1002");
  await expect(table).toHaveAttribute("aria-rowcount", "2");
  await expect(search).toBeFocused();
  await search.fill("100");
  await page
    .getByRole("combobox", { name: "Sonata", exact: true })
    .selectOption("2");
  await page
    .getByRole("combobox", { name: "Main stat", exact: true })
    .selectOption("atk_pct");
  await page
    .getByRole("combobox", { name: "Substat", exact: true })
    .selectOption("crit_rate");
  await page
    .getByRole("combobox", { name: "Level", exact: true })
    .selectOption("1");
  await page
    .getByRole("combobox", { name: "Owner", exact: true })
    .selectOption("none");
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("highest");
  await page.getByLabel("Has unknown fields").check();
  await expect(page).toHaveURL(unknownQuery);
  const url = new URL(page.url());
  expect(Object.fromEntries(url.searchParams)).toEqual({
    q: "100",
    sonata: "2",
    main: "atk_pct",
    sub: "crit_rate",
    level: "1",
    owner: "none",
    sort: "highest",
    unknown: "yes",
  });
  await page.reload();
  await expect(table).toHaveAttribute("aria-rowcount", "2");
  await expect(table).toContainText("#1001");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375
  );
  await page.getByRole("button", { name: "Filters (7)" }).click();
  await search.fill("missing");
  await expect(
    page.getByRole("heading", { name: "No matching Echoes" })
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(table).toHaveAttribute("aria-rowcount", "3");
});
test("keyboard focus follows a sorted Echo across virtual windows and survives removal", async ({
  page,
  context,
  baseURL,
}) => {
  const { user, refreshAll } = await setup(context, baseURL);
  const first = await user.run(async (ctx) => {
    const id = await requireUserId(ctx);
    const ids = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        ctx.db.insert("echoes", accountRow(id, echo(i)))
      )
    );
    return ids[0];
  });
  if (!first) {
    throw new Error("Missing first row");
  }
  await page.goto("/echoes?sort=lowest");
  const region = page.getByRole("region", { name: "Echo inventory" });
  await region.press("ArrowDown");
  const focus = page.locator("tr:focus-within");
  await expect(focus).toContainText("#1000");
  await user.run((ctx) => ctx.db.patch("echoes", first, { level: 25 }));
  await refreshAll();
  await expect(focus).toHaveAttribute("aria-rowindex", "101");
  await expect(focus).toContainText("#1000");
  expect(await region.evaluate((node) => node.scrollTop)).toBe(0);
  await page.keyboard.press("ArrowUp");
  await expect(focus).toHaveAttribute("aria-rowindex", "100");
  await expect(focus).toBeInViewport();
  await page.keyboard.press("ArrowDown");
  await expect(focus).toContainText("#1000");
  await user.run((ctx) => ctx.db.delete("echoes", first));
  await refreshAll();
  await expect(page.getByRole("table")).toHaveAttribute("aria-rowcount", "100");
  await expect(focus).toHaveAttribute("aria-rowindex", "100");
});

test("focus stays in the bag when the last synced Echo disappears", async ({
  page,
  context,
  baseURL,
}) => {
  const { user, refreshAll } = await setup(context, baseURL);
  const id = await user.run(async (ctx) =>
    ctx.db.insert("echoes", accountRow(await requireUserId(ctx), echo(1)))
  );
  await page.goto("/echoes");
  await page.getByRole("region", { name: "Echo inventory" }).press("ArrowDown");
  await expect(page.locator("tr:focus-within")).toContainText("#1001");
  await user.run((ctx) => ctx.db.delete("echoes", id));
  await refreshAll();
  await expect(page.locator(":focus")).toContainText("No Echoes to show");
});
