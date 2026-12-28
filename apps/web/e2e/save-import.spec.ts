import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { api } from "../../../convex/_generated/api";
import bundle from "../../../tests/golden/bundle/valid.json" with {
  type: "json",
};
import { publishBundle, setup } from "./account-backend";

const fileLabel = /^Choose (?:a|another) file$/u;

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
    reviewed: [],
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
    { echoes: [], weapons: [upgraded], resonators: [], reviewed: [weapon] },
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

test("a retry after another tab saves reopens the current review and keeps progress", async ({
  page,
  baseURL,
}) => {
  const { user, imports, refreshAll } = await start(page, baseURL);
  imports.failAt = 2;
  const weapons = Array.from({ length: 500 }, () => ({
    ...weapon,
    equippedBy: null,
    instanceId: crypto.randomUUID(),
  }));
  const save = await review(page, {
    ...empty,
    weapons,
    resonators: [{ resonatorId: 1, resonanceChain: 2 }],
  });
  await save.click();
  const retry = page.getByRole("button", { name: "Retry save" });
  await expect(retry).toBeEnabled();
  await user.mutation(api.account.applyImport, {
    reviewed: [],
    echoes: [],
    weapons: [],
    resonators: [{ resonatorId: 1, resonanceChain: 3 }],
  });
  await retry.click();
  await expect(
    page.getByText("Saved 1 of 2 parts. Your account changed")
  ).toBeVisible();
  await expect(retry).toHaveCount(0);
  await page.locator("summary").filter({ hasText: "Updated" }).click();
  await expect(page.getByText("Resonance chain · 3 to 2")).toBeVisible();
  expect(
    await user.run((ctx) => ctx.db.query("resonators").unique())
  ).toMatchObject({ resonanceChain: 3 });
  imports.failAt = imports.attempts + 1;
  await save.click();
  await expect(retry).toBeEnabled();
  await expect(page.getByText("Saved 1 of 2 parts.")).toBeVisible();
  await user.run(async (ctx) => {
    const old = await ctx.db.query("gameVersions").unique();
    if (old) {
      await ctx.db.patch(old._id, { isActive: false });
    }
  });
  await publishBundle(
    user,
    page,
    "https://assets.example/new.json",
    JSON.stringify({ ...bundle, patch: "next" }),
    "4.0.8-5"
  );
  await refreshAll();
  await expect(page.getByText("Game data · Patch 4.0.8-5")).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(save).toBeEnabled();
  await expect(page.getByText("Saved 1 of 2 parts.")).toBeVisible();
  await expect(page.getByText("1 item will change.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Review for this browser" })
  ).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Stopped. Saved 1 of 2 parts.")).toBeVisible();
  await page.getByRole("button", { name: "Review for this browser" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Stopped. Saved 1 of 2 parts.")).toBeVisible();
  await expect(page.getByText("Nothing was written")).toHaveCount(0);
  await page.goto("/account");
  await page.goto("/app/import");
  await expect(
    page.getByText("Previous account import · Saved 1 of 2 parts.")
  ).toBeVisible();
  // Another tab completes the outstanding part.
  const resonators = [{ resonatorId: 1, resonanceChain: 2 }];
  await user.mutation(api.account.applyImport, {
    reviewed: [{ resonatorId: 1, resonanceChain: 3 }],
    echoes: [],
    weapons: [],
    resonators,
  });
  await review(page, { ...empty, weapons, resonators });
  await expect(page.getByText("No changes.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Review fixture")).toBeVisible();
  await expect(page.getByText("Previous account import")).toHaveCount(0);
});

test("saving locks the review and warns when another tab signs out", async ({
  page,
  baseURL,
  context,
}) => {
  const { gate, imports } = await start(page, baseURL);
  const tab = await context.newPage();
  await tab.goto("/account");
  const save = await review(page, { ...empty, weapons: [weapon] });
  let release!: () => void;
  gate.opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  await save.click();
  await expect.poll(() => imports.attempts).toBe(1);
  await expect(
    page.getByRole("button", { name: "Review for this browser" })
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await expect(page.getByLabel(fileLabel)).toHaveCount(0);
  await tab.getByRole("button", { name: "Sign out" }).click();
  await expect(tab.getByText("Signed out")).toBeVisible();
  await page.bringToFront();
  await expect(
    page.getByText("only part of the import may have been saved")
  ).toBeVisible();
  release();
});

test("signed-in local review works without an authenticated Convex connection", async ({
  page,
  baseURL,
}) => {
  const { imports } = await start(page, baseURL);
  await page.route("**/api/auth/convex/token", (route) =>
    route.fulfill({ json: { token: null } })
  );
  await loadImport(page, { ...empty, weapons: [weapon] });
  await page.getByRole("button", { name: "Save in this browser" }).click();
  await expect(page.getByText("Saved in this browser.")).toBeVisible();
  expect(imports.attempts).toBe(0);
});

test("saving a complete Echo again makes no additional write", async ({
  page,
  baseURL,
}) => {
  const { imports } = await start(page, baseURL);
  const echo = {
    instanceId: crypto.randomUUID(),
    echoId: 3,
    sonataId: 5,
    cost: 1,
    rarity: 5,
    level: 0,
    mainStat: { key: "atk_pct", value: 1.5 },
    locked: false,
    discarded: false,
    substats: [],
    equippedBy: null,
  };
  await (await review(page, { ...empty, echoes: [echo] })).click();
  await expect(page.getByText("Saved to account.")).toBeVisible();
  const save = await review(page, {
    ...empty,
    echoes: [{ ...echo, instanceId: crypto.randomUUID() }],
  });
  await expect(page.getByText("No changes.")).toBeVisible();
  await expect(save).toBeDisabled();
  expect(imports.attempts).toBe(1);
});

test("an unavailable pairing query leaves browser review usable", async ({
  page,
  baseURL,
}) => {
  const { imports, frames } = await start(page, baseURL);
  imports.failPairing = true;
  await loadImport(page, { ...empty, weapons: [weapon] });
  await expect
    .poll(() => frames.some((frame) => frame.includes("devices:pairingState")))
    .toBe(true);
  await expect(
    page.getByRole("button", { name: "Review for account" })
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Save in this browser" }).click();
  await expect(page.getByText("Saved in this browser.")).toBeVisible();
  expect(imports.attempts).toBe(0);
});

test("six slotless Echoes for one owner are explained before any account write", async ({
  page,
  baseURL,
}) => {
  const { imports } = await start(page, baseURL);
  const echoes = Array.from({ length: 6 }, () => ({
    instanceId: crypto.randomUUID(),
    echoId: 3,
    equippedBy: 1,
  }));
  const save = await review(page, { ...empty, echoes });
  await expect(
    page.getByText("A Resonator can equip up to five Echoes.")
  ).toBeVisible();
  await expect(save).toBeDisabled();
  expect(imports.attempts).toBe(0);
});

test("a new account can choose its own destination after a partial save", async ({
  page,
  baseURL,
  context,
}) => {
  const { imports } = await start(page, baseURL);
  imports.failAt = 2;
  const weapons = Array.from({ length: 500 }, () => ({
    ...weapon,
    equippedBy: null,
    instanceId: crypto.randomUUID(),
  }));
  const save = await review(page, {
    ...empty,
    weapons,
    resonators: [{ resonatorId: 1, level: 1 }],
  });
  await save.click();
  await expect(page.getByRole("button", { name: "Retry save" })).toBeEnabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  const local = page.getByRole("button", { name: "Review for this browser" });
  await local.click();
  await expect(page.getByText("Saved 1 of 2 parts.")).toBeVisible();
  const tab = await context.newPage();
  await tab.goto("/account");
  await tab.getByRole("button", { name: "Sign out" }).click();
  await expect(tab.getByText("Signed out")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Review for account" })
  ).toHaveCount(0);
  await start(page, baseURL);
  await page.bringToFront();
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange"))
  );
  await page.getByRole("button", { name: "Review for account" }).click();
  await expect(save).toBeEnabled();
  await expect(local).toBeEnabled();
  await expect(page.getByText("Saved 1 of 2 parts.")).toHaveCount(0);
});
