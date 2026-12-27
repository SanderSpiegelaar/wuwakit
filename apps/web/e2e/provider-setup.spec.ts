import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { watchKey } from "./support/key-leak";

const key = "synthetic+only/22=";

function stored(page: Page) {
  return page.evaluate(
    (value) => JSON.stringify(localStorage).includes(value),
    key
  );
}

test("bind the key to one provider and exact endpoint on this device", async ({
  page,
}) => {
  const assertPrivate = await watchKey(page, key, []);
  await page.goto("/provider");
  const provider = page.getByRole("combobox", { name: "Provider" });
  const model = page.getByLabel("Model");
  const password = page.getByLabel("API key");
  const save = page.getByRole("button", { name: "Save settings" });
  await expect(page.getByText("openrouter.ai")).toBeVisible();
  await model.fill("test-model");
  await password.fill(key);
  await save.click();
  expect(await stored(page)).toBe(true);
  await assertPrivate();
  await page.reload();
  await expect(model).toHaveValue("test-model");
  expect(await stored(page)).toBe(true);
  await assertPrivate();
  await provider.selectOption("Custom");
  await expect(password).toHaveValue("");
  expect(await stored(page)).toBe(false);
  await assertPrivate();

  const base = page.getByLabel("Base URL");
  await model.fill("local");
  await base.fill("https://example.test/v1");
  await password.fill(key);
  await save.click();
  expect(await stored(page)).toBe(true);
  await base.fill("https://example.test/v2");
  await expect(password).toHaveValue("");
  expect(await stored(page)).toBe(false);
  await assertPrivate();
  await save.click();
  await expect(page.getByText("Saved on this device.")).toBeVisible();
  await password.fill(key);
  await save.click();
  expect(await stored(page)).toBe(true);
  await page.getByRole("button", { name: "Clear settings" }).click();
  expect(await stored(page)).toBe(false);
  await expect(password).toHaveValue("");
  await page.reload();
  await expect(model).toBeEnabled();
  await expect(model).toHaveValue("");
  await assertPrivate();
});

test("a second tab cannot restore a key that was cleared elsewhere", async ({
  context,
  page,
}) => {
  const other = await context.newPage();
  await page.goto("/provider");
  await page.getByLabel("Model").fill("test-model");
  await page.getByLabel("API key").fill(key);
  await page.getByRole("button", { name: "Save settings" }).click();
  await other.goto("/provider");
  await expect(other.getByLabel("API key")).toHaveValue(key);
  await page.getByRole("button", { name: "Clear settings" }).click();
  await expect(other.getByLabel("API key")).toHaveValue("");
  await other.getByLabel("Model").fill("next-model");
  await other.getByRole("button", { name: "Save settings" }).click();
  expect(await stored(other)).toBe(false);
});

test("detect a URL-encoded key in an app request", async ({ page }) => {
  const assertPrivate = await watchKey(page, key, []);
  await page.route("**/control", (route) => route.fulfill({ status: 204 }));
  await page.goto("/provider");
  await page.evaluate(async (value) => {
    await fetch("/control", {
      method: "POST",
      body: encodeURIComponent(value),
    });
  }, key);
  await expect(assertPrivate()).rejects.toThrow("request body");
});

test("detect a Base64 key in an app WebSocket frame", async ({ page }) => {
  await page.routeWebSocket("**/control", (socket) => {
    socket.onMessage(() => socket.send("received"));
  });
  const assertPrivate = await watchKey(page, key, []);
  await page.goto("/provider");
  await page.evaluate(
    (value) =>
      new Promise<void>((resolve) => {
        const socket = new WebSocket("/control");
        socket.onopen = () => socket.send(btoa(value));
        socket.onmessage = () => {
          socket.close();
          resolve();
        };
      }),
    key
  );
  await expect(assertPrivate()).rejects.toThrow("WebSocket frame");
});
