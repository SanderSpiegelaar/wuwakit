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
    page.locator("details").filter({ hasText: "Fields left out" })
  ).toContainText("rotation");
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
  await page.getByText("Fields left out").click();
  await expect(page.getByText("rotation")).toBeVisible();
  await page.locator("summary").filter({ hasText: "New" }).click();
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
  await expect(
    page.getByRole("heading", { name: "Is this the same Blade?" })
  ).toBeVisible();
  await expect(page.getByText("Yours · 1")).toBeVisible();
  await expect(page.getByText("Import · 2")).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
  await page.getByRole("button", { name: "No, another copy" }).click();
  const updated = page.locator("summary").filter({ hasText: "Updated" });
  await updated.click();
  await expect(page.getByText("Owner · Spark to Unknown")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Yes, the same one" }).click();
  await updated.click();
  await expect(page.getByText("Rank · 1 to 2")).toBeVisible();
  const tab = await context.newPage();
  await review(tab, { ...empty, resonators: [{ resonatorId: 1, level: 1 }] });
  await save(tab);
  await expect(page.getByText("Local account changed")).toBeVisible();
  await updated.click();
  await expect(page.getByText("Rank · 1 to 2")).toBeVisible();
  await save(page);
  expect(JSON.parse(await stored(page))).toMatchObject({
    weapons: [{ ...weapon, rank: 2 }],
    resonators: [{ resonatorId: 1, level: 1 }],
  });
});

test("a deferred question keeps the saved item and comes back at the next import", async ({
  page,
}) => {
  await review(page, original);
  await save(page);
  const records = {
    ...empty,
    weapons: [upgraded],
    resonators: [{ resonatorId: 1, level: 1 }],
  };
  const later = page.getByRole("button", { name: "Not sure, decide later" });
  await review(page, records);
  await later.click();
  const skipped = page.locator("details", { hasText: "Left for later" });
  await skipped.locator("summary").click();
  await expect(skipped.getByText("Blade", { exact: true })).toBeVisible();
  await expect(page.getByText("1 item will change.")).toBeVisible();
  await save(page);
  expect(JSON.parse(await stored(page))).toMatchObject({
    weapons: [weapon],
    resonators: [{ resonatorId: 1, level: 1 }],
  });
  await review(page, records);
  await expect(later).toBeVisible();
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

test("keyboard review asks one question at a time before saving", async ({
  page,
}) => {
  await review(page, original);
  await save(page);
  await review(page, {
    ...empty,
    weapons: [
      upgraded,
      {
        ...upgraded,
        instanceId: crypto.randomUUID(),
        rank: 3,
        equippedBy: null,
      },
    ],
  });
  const another = page.getByRole("button", { name: "No, another copy" });
  await expect(page.getByText("Question 1 of 2")).toBeVisible();
  await expect(page.getByText("Import · 3")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByText("Compare all details")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(another).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Question 2 of 2")).toBeVisible();
  await expect(page.getByText("Import · 3")).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
  await expect(another).toBeEnabled();
  await another.press("Enter");
  await expect(saveButton(page)).toBeEnabled();
  await save(page);
  expect(JSON.parse(await stored(page)).weapons).toHaveLength(3);
});

test("review errors include the Rust field path and message", async ({
  page,
}) => {
  await page.goto("/app/import");
  await page.getByLabel("Review fixture").fill(
    JSON.stringify({
      kind: "observations",
      records: { ...empty, weapons: [{ ...weapon, rank: 9 }] },
      unsupportedFields: [],
    })
  );
  await expect(
    page.getByText("weapons[0].rank · Expected rank 1 to 5")
  ).toBeVisible();
  await expect(saveButton(page)).toBeDisabled();
});

test("page through possible matches to update an existing copy", async ({
  page,
}) => {
  const weapons = Array.from({ length: 51 }, () => ({
    ...weapon,
    equippedBy: null,
    instanceId: crypto.randomUUID(),
  }));
  await review(page, { ...empty, weapons });
  await save(page);
  await review(page, {
    ...empty,
    weapons: [{ ...upgraded, equippedBy: null }],
  });
  const matches = page.getByRole("button", { name: "Match copy" });
  await expect(matches).toHaveCount(50);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(matches).toHaveCount(1);
  await page.getByRole("button", { name: "Match copy 51" }).click();
  await expect(saveButton(page)).toBeEnabled();
  await save(page);
  const saved = JSON.parse(await stored(page)).weapons;
  expect(saved).toHaveLength(51);
  expect(saved).toContainEqual(expect.objectContaining({ rank: 2 }));
});
