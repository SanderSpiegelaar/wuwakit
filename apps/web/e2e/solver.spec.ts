import { expect, test } from "./fixtures";

const wasmAsset = /\.wasm(?:\?|$)/u;

test("the solver worker loads Rust and adds two numbers", async ({ page }) => {
  await page.goto("/");
  const wasm = page.waitForResponse(wasmAsset);
  // A click before hydration does nothing, so repeat it until the page responds.
  await expect(async () => {
    await page
      .getByRole("button", { name: "Check solver" })
      .click({ timeout: 1000 });
    await expect(
      page.getByRole("status").filter({ hasText: "2 + 3 = 5" })
    ).toBeVisible({ timeout: 2000 });
  }).toPass();
  expect((await wasm).status()).toBe(200);
});
