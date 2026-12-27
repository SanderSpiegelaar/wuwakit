import { expect, test } from "./fixtures";

test("the first tab skips navigation and reaches the solver", async ({
  page,
}) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" })
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "View Echo bag" })).toBeFocused();
});

for (const width of [375, 1280]) {
  test(`navigate by keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto("/");
    // Before hydration, Enter reloads the page and drops the focus.
    await expect(page.getByText("Game data is not loaded yet.")).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Main" });
    await page.keyboard.press("Tab");
    for (const name of ["Solver", "Echo bag", "Devices", "AI provider"]) {
      // biome-ignore lint/performance/noAwaitInLoops: Each Tab starts from the previous link.
      await page.keyboard.press("Tab");
      const link = nav.getByRole("link", { name });
      await expect(link).toBeFocused();
      await expect(link).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await expect(nav.locator('[aria-current="page"]')).toHaveText(name);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
      ).toBe(width);
    }
  });
}
