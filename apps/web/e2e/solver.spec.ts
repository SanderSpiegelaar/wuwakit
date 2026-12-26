import { expect, test } from "./fixtures";

const wasmAsset = /\.wasm(?:\?|$)/u;

test("the solver worker loads Rust and adds two numbers", async ({ page }) => {
  await page.goto("/");
  const wasm = page.waitForResponse(wasmAsset);
  await page.getByRole("button", { name: "Check solver" }).click();
  expect((await wasm).status()).toBe(200);
  await expect(page.getByRole("status")).toHaveText("2 + 3 = 5");
});
