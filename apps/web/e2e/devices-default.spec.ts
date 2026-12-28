import { api } from "../../../convex/_generated/api";
import { setup } from "./account-backend";
import { expect, test } from "./fixtures";

test("devices only lists and revokes existing access by default", async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(
    process.env.NEXT_PUBLIC_DESKTOP_PAIRING === "1",
    "Pairing is enabled in this build."
  );
  const { user } = await setup(context, baseURL);
  await user.action(api.devices.pair, { deviceName: "Office" });
  await page.goto("/devices");
  await expect(page.getByText("Office · Never used")).toBeVisible();
  await expect(
    page.getByText("The Windows app can’t be connected yet.")
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Pair another PC" })
  ).toHaveCount(0);
  await page.getByText("Remove access", { exact: true }).click();
  await page.getByRole("button", { name: "Remove access for Office" }).click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect(page.getByText("No PC paired")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pair a PC" })).toHaveCount(0);
});
