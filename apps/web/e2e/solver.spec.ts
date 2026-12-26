import { expect, test } from "@playwright/test";

const wasmAsset = /\.wasm(?:\?|$)/u;

test("the solver worker loads Rust and adds two numbers", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  const wasm = page.waitForResponse(wasmAsset);
  await page.getByRole("button", { name: "Check solver" }).click();
  expect((await wasm).status()).toBe(200);
  await expect(page.getByRole("status")).toHaveText("2 + 3 = 5");
  expect(errors).toEqual([]);
});
