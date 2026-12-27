import { createHash } from "node:crypto";
import type { Page } from "@playwright/test";
import bundle from "../../../tests/golden/bundle/valid.json" with {
  type: "json",
};
import { setup } from "./account-backend";
import { expect, test } from "./fixtures";

const version = "4.0.8-4";
const { patch } = bundle;
const empty = {
  schemaVersion: 1,
  patch,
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
  instanceId: "00000000-0000-4000-8000-000000000001",
};
const other = "00000000-0000-4000-8000-000000000002";
const original = { ...empty, weapons: [weapon] };
const upgraded = { ...weapon, instanceId: other, rank: 2 };

test.beforeEach(async ({ context, baseURL }) => {
  const { user } = await setup(context, baseURL);
  const body = JSON.stringify(bundle);
  const url = "https://assets.example/review.json";
  await user.run((ctx) =>
    ctx.db.insert("gameVersions", {
      version,
      isActive: true,
      releasedAt: 1,
      gameDataUrl: url,
      gameDataHash: createHash("sha256").update(body).digest("hex"),
    })
  );
  await context.route(url, (route) =>
    route.fulfill({
      body,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
    })
  );
});

async function review(page: Page, records: unknown) {
  await page.goto("/app/import");
  await expect(page.getByText("Game data · Patch")).toBeVisible();
  await page.getByLabel("Review fixture").fill(
    JSON.stringify({
      kind: "observations",
      records,
      unsupportedFields: ["rotation"],
    })
  );
  await expect(
    page.getByText("Unsupported fields skipped · rotation")
  ).toBeVisible();
}

function saveButton(page: Page) {
  return page.getByRole("button", { name: "Save in this browser" });
}

async function save(page: Page) {
  await saveButton(page).press("Enter");
  await expect(page.getByText("Saved in this browser.")).toBeVisible();
}

function stored(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open("wuwakit-account");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const request = db
            .transaction("account")
            .objectStore("account")
            .get("wos");
          db.close();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        };
      })
  );
}

test("equal copies survive a repeat with fresh IDs", async ({ page }) => {
  const copy = { ...weapon, equippedBy: null };
  await review(page, {
    ...empty,
    weapons: [copy, { ...copy, instanceId: other }],
  });
  await expect(
    page.getByRole("heading", { name: "New weapon · Blade" })
  ).toHaveCount(2);
  await save(page);
  const before = await stored(page);
  expect(JSON.parse(before).weapons).toHaveLength(2);
  await review(page, {
    ...empty,
    weapons: [1, 2].map(() => ({ ...copy, instanceId: crypto.randomUUID() })),
  });
  await expect(page.getByText("No changes.")).toBeVisible();
  await expect(saveButton(page)).toBeDisabled();
  expect(await stored(page)).toBe(before);
});

test("an account from an older patch takes a new import", async ({ page }) => {
  await review(page, original);
  await save(page);
  await page.evaluate(
    (old) =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open("wuwakit-account");
        open.onsuccess = () => {
          const change = open.result.transaction("account", "readwrite");
          change.objectStore("account").put(old, "wos");
          change.oncomplete = () => resolve();
          open.result.close();
        };
      }),
    JSON.stringify({ ...original, patch: "3.9" })
  );
  await review(page, { ...empty, resonators: [{ resonatorId: 1, level: 1 }] });
  await save(page);
  await expect(page.getByText("Saved in this browser.")).toBeFocused();
  expect(JSON.parse(await stored(page))).toMatchObject({
    patch,
    weapons: [weapon],
    resonators: [{ resonatorId: 1 }],
  });
});

test("review a match or owner loss and rematch after another tab saves", async ({
  page,
  context,
}) => {
  await review(page, original);
  await save(page);
  await review(page, { ...empty, weapons: [upgraded] });
  const choice = page.getByRole("combobox", {
    name: "Is this the same weapon? Blade · Level 1",
  });
  await expect(saveButton(page)).toBeDisabled();
  await choice.selectOption("new");
  await expect(page.getByText("Owner · Spark to Unknown")).toBeVisible();
  await choice.selectOption(weapon.instanceId);
  await expect(page.getByText("Rank · 1 to 2")).toBeVisible();
  const tab = await context.newPage();
  await review(tab, { ...empty, resonators: [{ resonatorId: 1, level: 1 }] });
  await save(tab);
  await expect(page.getByText("Local account changed")).toBeVisible();
  await expect(choice).toHaveValue(weapon.instanceId);
  await save(page);
  expect(JSON.parse(await stored(page))).toMatchObject({
    weapons: [{ ...weapon, rank: 2 }],
    resonators: [{ resonatorId: 1, level: 1 }],
  });
});

test("cancel and an aborted write preserve the exact stored bytes", async ({
  page,
}) => {
  await review(page, original);
  await save(page);
  const before = await stored(page);
  const addition = { ...empty, resonators: [{ resonatorId: 1 }] };
  await review(page, addition);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Import cancelled")).toBeVisible();
  expect(await stored(page)).toBe(before);
  await review(page, addition);
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (this.name === "account") {
        this.transaction.abort();
      }
      return request;
    };
  });
  await saveButton(page).click();
  await expect(page.getByText("Could not save")).toBeVisible();
  expect(await stored(page)).toBe(before);
});
