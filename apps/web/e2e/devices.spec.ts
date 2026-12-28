import type { Page } from "@playwright/test";
import { api } from "../../../convex/_generated/api";
import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import { setup } from "./account-backend";
import { expect, test } from "./fixtures";

const tokenPattern = /^[a-f0-9]{64}$/u;

async function start(page: Page, replace = false) {
  await page
    .getByRole("button", {
      name: replace ? "Pair another PC" : "Pair a PC",
    })
    .click();
  const name = page.getByLabel("Device name");
  await name.fill("Laptop");
  await name.press("Enter");
}

test("pair once, forget the token and revoke across tabs", async ({
  context,
  page,
  baseURL,
}) => {
  const { gate } = await setup(context, baseURL);
  let resolve = () => {
    // Replaced below.
  };
  gate.opened = new Promise((done) => {
    resolve = done;
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/devices");
  await start(page);
  await expect(page.getByText("Creating token…")).toBeVisible();
  await page.keyboard.press("Escape");
  resolve();
  const code = page.locator("code");
  await expect(code).toBeVisible();
  const token = await code.innerText();
  expect(tokenPattern.test(token)).toBe(true);
  await page.getByRole("button", { name: "Copy token" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Token copied." })
  ).toBeVisible();
  expect(
    await page.evaluate(
      async (value) => (await navigator.clipboard.readText()) === value,
      token
    )
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375
  );
  await page.reload();
  await expect(page.getByText("Laptop · Never used")).toBeVisible();
  expect(
    await page.evaluate(
      (value) =>
        [
          document.documentElement.outerHTML,
          JSON.stringify(localStorage),
          JSON.stringify(sessionStorage),
          location.href,
        ].some((text) => text.includes(value)),
      token
    )
  ).toBe(false);
  const other = await context.newPage();
  await other.goto("/devices");
  await expect(
    other.getByRole("heading", { name: "Laptop is paired" })
  ).toBeVisible();
  await page.getByText("Remove access", { exact: true }).click();
  await page.getByRole("button", { name: "Remove access for Laptop" }).click();
  await expect(
    page.getByText("local data stays usable", { exact: false })
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Remove access for Laptop" }).click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect(other.getByText("No PC paired")).toBeVisible();
});

for (const same of [true, false]) {
  test(`cancel then replace for ${same ? "the same" : "another"} account`, async ({
    page,
    context,
    baseURL,
  }) => {
    const { user, answers } = await setup(context, baseURL);
    await user.action(api.devices.pair, { deviceName: "Office" });
    await user.run(async (ctx) => {
      await ctx.db.insert(
        "echoes",
        accountRow(await requireUserId(ctx), { instanceId: "1", echoId: 100 })
      );
    });
    const before = await user.query(api.devices.pairingState);
    await page.goto("/devices");
    await start(page, true);
    await page.getByRole("button", { name: "No, keep inventory" }).click();
    expect(answers).toEqual([]);
    expect(await user.query(api.devices.pairingState)).toEqual(before);
    await start(page, true);
    await page.getByRole("button", { name: "Yes, continue" }).click();
    await page
      .getByRole("button", {
        name: same ? "Yes, same account" : "No, different account",
      })
      .click();
    await expect(page.locator("code")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("code")).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.locator("code")).toHaveCount(0);
    expect(answers).toEqual([same]);
    expect(await user.query(api.devices.pairingState)).toMatchObject({
      device: { deviceName: "Laptop" },
      hasData: false,
    });
  });
}

test("new inventory during pairing still requires consent", async ({
  context,
  page,
  baseURL,
}) => {
  const { user, answers } = await setup(context, baseURL);
  await page.goto("/devices");
  await page.getByRole("button", { name: "Pair a PC" }).click();
  await page.getByLabel("Device name").fill("Home");
  await user.run(async (ctx) => {
    await ctx.db.insert(
      "echoes",
      accountRow(await requireUserId(ctx), { instanceId: "1", echoId: 100 })
    );
  });
  await page.getByRole("button", { name: "Create token" }).click();
  await expect(
    page.getByRole("heading", { name: "Replace your stored inventory?" })
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(answers).toEqual([undefined]);
  expect(await user.query(api.devices.pairingState)).toEqual({
    device: null,
    hasData: true,
  });
});

test("leaving the token page forgets the only copy", async ({
  context,
  page,
  baseURL,
}) => {
  await setup(context, baseURL);
  await page.goto("/devices");
  await start(page);
  await expect(
    page.getByText("you can’t see this token again.", { exact: false })
  ).toBeVisible();
  await expect(page).toHaveURL("/devices");
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page).toHaveURL("/account");
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Laptop is paired" })
  ).toBeVisible();
  await expect(page.locator("code")).toHaveCount(0);
});
