import { api } from "../../../convex/_generated/api";
import { setup } from "./account-backend";
import { expect, test } from "./fixtures";

test("cancel, delete by keyboard and sign back in to an empty account", async ({
  page,
  context,
  baseURL,
}) => {
  const { user, signInAgain } = await setup(context, baseURL);
  await user.mutation(api.account.applyImport, {
    reviewed: [],
    echoes: [{ instanceId: crypto.randomUUID(), echoId: 10 }],
    weapons: [],
    resonators: [],
  });
  const before = await user.query(api.devices.pairingState);
  expect(before.hasData).toBe(true);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/devices");
  async function openDeletion() {
    await page.getByRole("button", { name: "Menu" }).press("Enter");
    await page
      .getByRole("link", { name: "Account", exact: true })
      .press("Enter");
    await page.getByRole("button", { name: "Sign out" }).focus();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: "Delete account" })
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      page.getByLabel("Type DELETE to enable the delete button")
    ).toBeVisible();
  }
  await openDeletion();
  await page.getByRole("link", { name: "Cancel" }).press("Enter");
  await expect(page).toHaveURL("/account");
  expect(await user.query(api.devices.pairingState)).toEqual(before);
  await openDeletion();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375
  );
  const input = page.getByLabel("Type DELETE to enable the delete button");
  await input.fill("delete");
  await expect(
    page.getByRole("button", { name: "Delete account" })
  ).toBeDisabled();
  await input.fill("DELETE");
  await input.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Account deleted" })
  ).toBeVisible();
  await page.getByRole("button", { name: "Menu" }).press("Enter");
  await page.getByRole("link", { name: "Account", exact: true }).press("Enter");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  const fresh = await signInAgain();
  await page.goto("/devices");
  await expect(page.getByText("No PC paired")).toBeVisible();
  expect(await fresh.query(api.devices.pairingState)).toEqual({
    device: null,
    hasData: false,
  });
});
