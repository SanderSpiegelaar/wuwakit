import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { api } from "../../../convex/_generated/api";
import bundle from "../../../tests/golden/bundle/valid.json" with {
  type: "json",
};
import { publishBundle, setup } from "./account-backend";

const empty = {
  schemaVersion: 1,
  patch: bundle.patch,
  echoes: [],
  weapons: [],
  resonators: [],
};
const weapon = {
  weaponId: 2,
  level: 1,
  ascension: 0,
  rank: 1,
  equippedBy: 1,
  instanceId: crypto.randomUUID(),
};

async function start(page: Page, baseURL?: string) {
  const backend = await setup(page.context(), baseURL);
  await publishBundle(
    backend.user,
    page.context(),
    "https://assets.example/save.json",
    JSON.stringify(bundle),
    "4.0.8-4"
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  return { ...backend, errors };
}

async function loadImport(page: Page, records: unknown) {
  await page.goto("/app/import");
  await expect(page.getByText("Game data · Patch")).toBeVisible();
  await page
    .getByLabel("Review fixture")
    .fill(
      JSON.stringify({ kind: "observations", records, unsupportedFields: [] })
    );
}

async function review(page: Page, records: unknown) {
  await loadImport(page, records);
  await page.getByRole("button", { name: "Review for account" }).click();
  return page.getByRole("button", { name: "Save to account" });
}

test("account review keeps the chosen ID and unseen fields, then repeats without a write", async ({
  page,
  baseURL,
}) => {
  const { user, frames, errors } = await start(page, baseURL);
  await user.mutation(api.account.applyImport, {
    echoes: [],
    weapons: [weapon],
    resonators: [{ resonatorId: 1, level: 1 }],
  });
  const incoming = {
    ...empty,
    weapons: [{ instanceId: crypto.randomUUID(), weaponId: 2, rank: 2 }],
  };
  const save = await review(page, incoming);
  await expect(
    page.getByRole("button", { name: "Yes, the same one" })
  ).toBeVisible();
  await expect(save).toHaveCount(0);
  await page.getByRole("button", { name: "Yes, the same one" }).click();
  await page.locator("summary").filter({ hasText: "Updated" }).click();
  await expect(page.getByText("Rank · 1 to 2")).toBeVisible();
  await save.press("Enter");
  await expect(page.getByText("Saved to account.")).toBeVisible();
  const writes = () =>
    frames
      .map((frame) => JSON.parse(frame))
      .filter((frame) => frame.udfPath === "account:applyImport")
      .map((frame) => frame.args[0]);
  const upgraded = { ...weapon, rank: 2 };
  expect(writes()).toEqual([
    { echoes: [], weapons: [upgraded], resonators: [] },
  ]);
  const inventory = () => user.run((ctx) => ctx.db.query("weapons").collect());
  const before = await inventory();
  expect(before).toMatchObject([upgraded]);
  await review(page, {
    ...empty,
    weapons: [{ ...upgraded, instanceId: crypto.randomUUID() }],
  });
  await expect(page.getByText("No changes.")).toBeVisible();
  await expect(save).toBeDisabled();
  expect(await inventory()).toEqual(before);
  expect(writes()).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("a failed second part resumes with the remaining records", async ({
  page,
  baseURL,
}) => {
  const { user, imports, errors } = await start(page, baseURL);
  imports.failAt = 2;
  const weapons = Array.from({ length: 500 }, () => ({
    ...weapon,
    instanceId: crypto.randomUUID(),
    equippedBy: null,
  }));
  const save = await review(page, {
    ...empty,
    weapons,
    resonators: [{ resonatorId: 1, level: 1 }],
  });
  await save.click();
  await expect(page.getByText("Saved 1 of 2 parts.")).toBeVisible();
  const inventory = () =>
    user.run(async (ctx) => ({
      weapons: (await ctx.db.query("weapons").collect())
        .map((item) => item.instanceId)
        .sort(),
      roster: (await ctx.db.query("resonators").collect()).map(
        (item) => item.resonatorId
      ),
    }));
  const ids = weapons.map((item) => item.instanceId).sort();
  expect(await inventory()).toEqual({ weapons: ids, roster: [] });
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByText("Saved to account.")).toBeVisible();
  expect(await inventory()).toEqual({ weapons: ids, roster: [1] });
  expect(imports.attempts).toBe(3);
  expect(errors).toEqual([expect.stringContaining("TEST_FAILURE")]);
});

test("a desktop paired before the subscription updates refuses the save and leaves local review available", async ({
  page,
  baseURL,
}) => {
  const { user, errors, refreshAll } = await start(page, baseURL);
  const save = await review(page, { ...empty, weapons: [weapon] });
  await expect(save).toBeEnabled();
  await user.action(api.devices.pair, { deviceName: "Desktop" });
  await save.click();
  await expect(page.getByText("Saved 0 of 1 parts.")).toBeVisible();
  await expect(page.getByText("Only your paired desktop")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry save" })).toBeDisabled();
  await refreshAll();
  await page.getByRole("button", { name: "Review for this browser" }).click();
  await expect(
    page.getByRole("button", { name: "Review for account" })
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Save in this browser" }).click();
  await expect(page.getByText("Saved in this browser.")).toBeVisible();
  expect(await user.run((ctx) => ctx.db.query("weapons").collect())).toEqual(
    []
  );
  expect(errors).toEqual([expect.stringContaining("DEVICE_PAIRED")]);
});

test("signed-out review saves only in this browser", async ({
  page,
  baseURL,
}) => {
  const { imports, errors } = await start(page, baseURL);
  await page
    .context()
    .route("**/api/auth/get-session*", (route) =>
      route.fulfill({ body: "null", contentType: "application/json" })
    );
  await loadImport(page, { ...empty, weapons: [weapon] });
  await expect(
    page.getByRole("button", { name: "Review for account" })
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Save in this browser" }).click();
  await expect(page.getByText("Saved in this browser.")).toBeVisible();
  await loadImport(page, { ...empty, weapons: [weapon] });
  await expect(page.getByText("No changes.")).toBeVisible();
  expect(imports.attempts).toBe(0);
  expect(errors).toEqual([]);
});
