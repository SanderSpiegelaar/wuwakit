import { expect, test } from "./fixtures";

test("Home opens Builds", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("main").getByRole("link", { name: "Open app" }).click();
  await page.waitForURL("/builds");
  await expect(
    page.getByRole("heading", { name: "Builds", level: 1 })
  ).toBeVisible();
});

test("the first tab skips navigation on Builds", async ({ page }) => {
  await page.goto("/builds");
  await expect(page.getByRole("button", { name: "My account" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" })
  ).toBeFocused();
  await page.keyboard.press("Enter");
  const main = page.getByRole("main");
  await expect(main).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(main.getByRole("button", { name: "My account" })).toBeFocused();
});

for (const width of [375, 1280]) {
  test(`navigate by keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    const nav = page.getByRole("navigation", { name: "Main" });
    const sections = [
      "Builds",
      "Echoes",
      "Squads",
      "Farming",
      "Convene",
      "Planner",
      "Import my gear",
      "Account",
    ];
    for (const [index, name] of sections.entries()) {
      // biome-ignore lint/performance/noAwaitInLoops: Start each keyboard walk on Builds.
      await page.goto("/builds");
      await expect(page.getByText("Game data unavailable.")).toBeVisible();
      await page.keyboard.press("Tab");
      if (width === 375) {
        await openMenu();
      }
      async function openMenu() {
        await page.keyboard.press("Tab");
        const menu = nav.getByRole("button", { name: "Menu" });
        await expect(menu).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(menu).toHaveAttribute("aria-expanded", "true");
      }
      for (const label of sections.slice(0, index + 1)) {
        // biome-ignore lint/performance/noAwaitInLoops: Tab moves from the previous link.
        await page.keyboard.press("Tab");
        const link = nav.getByRole("link", { name: label });
        await expect(link).toBeFocused();
        await expect(link).toBeInViewport({ ratio: 1 });
      }
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: new RegExp(name === "Echoes" ? "Echo" : name, "iu"),
        })
      ).toBeVisible();
      await expect(nav.locator('[aria-current="page"]')).toHaveText(name);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
      ).toBe(width);
    }
    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in?returnTo=%2Faccount"
    );
    for (const [name, path] of [
      ["Devices", "/devices"],
      ["AI provider", "/provider"],
    ] as const) {
      // biome-ignore lint/performance/noAwaitInLoops: Return to Account between links.
      await main
        .getByRole("link", { name: new RegExp(name, "u") })
        .press("Enter");
      await expect(page).toHaveURL(path);
      await expect(main.getByRole("heading", { name, level: 1 })).toBeVisible();
      await page.goBack();
    }
  });
}
