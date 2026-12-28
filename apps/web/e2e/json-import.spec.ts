import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { api } from "../../../convex/_generated/api";
import bundle from "../../../tests/golden/bundle/valid.json" with {
  type: "json",
};
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";

const fileLabel = /^Choose (?:a|another) file$/u;

const weapon = {
  instanceId: crypto.randomUUID(),
  weaponId: 21_030_015,
  level: 1,
  ascension: 0,
  rank: 1,
  equippedBy: 1204,
};
const build = {
  schemaVersion: 1,
  patch: "4.0",
  echoes: [1, 2].map((equippedSlot) => ({
    instanceId: crypto.randomUUID(),
    echoId: 3,
    sonataId: 5,
    cost: 1,
    rarity: 5,
    level: 0,
    mainStat: { key: "atk_pct" as const, value: 1.5 },
    equippedBy: 1204,
    equippedSlot,
  })),
  weapons: [weapon],
  resonators: [{ resonatorId: 1204, level: 1, resonanceChain: 0 }],
};
const nonempty = /./u;
const markers = {
  userId: "private-user-marker",
  token: "private-token-marker",
  provider: "private-provider-marker",
};

let backendUserId: string;

test.beforeEach(async ({ page, context, baseURL }) => {
  const { user } = await setup(context, baseURL);
  await publishBundle(
    user,
    context,
    "https://assets.example/json.json",
    JSON.stringify({ ...bundle, patch: build.patch }),
    "4.0.8-4"
  );
  await user.mutation(api.account.applyImport, {
    reviewed: [],
    echoes: build.echoes,
    weapons: [
      weapon,
      { ...weapon, instanceId: crypto.randomUUID(), equippedBy: null },
    ],
    resonators: build.resonators,
  });
  backendUserId = await user.run(
    async (ctx) => (await ctx.db.query("weapons").first())?.userId ?? ""
  );
  await page.addInitScript((values) => {
    localStorage.setItem("wuwakit_byok_v1", JSON.stringify(values));
    localStorage.setItem("userId", values.userId);
    sessionStorage.setItem("token", values.token);
  }, markers);
  await page.goto("/app/import");
  await expect(page.getByLabel(fileLabel)).toBeVisible();
});

async function download(page: Page) {
  await page.getByRole("button", { name: "Prepare export" }).click();
  const ready = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download JSON" }).click();
  return readFile(await (await ready).path(), "utf8");
}

async function save(page: Page) {
  await page.getByRole("button", { name: "Review gear" }).press("Enter");
  await page.getByRole("button", { name: "Save in this browser" }).click();
  await expect(page.getByText("Saved in this browser.")).toBeVisible();
}

function file(buffer: Buffer) {
  return { name: "account.json", mimeType: "application/json", buffer };
}

test("a build keeps both copies, slots and owners in an empty browser", async ({
  page,
}) => {
  await page.getByText("Export JSON", { exact: true }).click();
  await page.getByLabel("Export scope").selectOption("1204");
  const json = await download(page);
  expect(JSON.parse(json)).toEqual({
    ...build,
    echoes: expect.arrayContaining(build.echoes),
  });
  await page.getByRole("button", { name: "Imported on this device" }).click();
  await expect(
    page.getByText("No account imported on this device.")
  ).toBeVisible();
  await page.getByLabel(fileLabel).setInputFiles(file(Buffer.from(json)));
  await save(page);
  await expect(page.getByRole("link", { name: "Open Builds" })).toHaveAttribute(
    "href",
    "/builds"
  );
  await page.getByText("Import another file").click();
  await page.getByText("Export JSON", { exact: true }).click();
  await page.getByRole("button", { name: "Imported on this device" }).click();
  expect(JSON.parse(await download(page))).toEqual(JSON.parse(json));
});

test("account downloads omit user, token and provider markers", async ({
  page,
}) => {
  await page.getByText("Export JSON", { exact: true }).click();
  const wos = await download(page);
  expect(JSON.parse(wos).weapons).toHaveLength(2);
  await page.getByLabel("Export format").selectOption("wutheringTools");
  const tools = await download(page);
  await page.getByLabel("Export format").selectOption("tacetLab");
  const tacet = await download(page);
  for (const marker of [...Object.values(markers), backendUserId]) {
    expect([wos, tools, tacet].join("")).not.toContain(marker);
  }
});

test("invalid files and oversized UTF-8 text leave the pasted account intact", async ({
  page,
}) => {
  const original = { ...build, echoes: [] };
  const text = page.getByLabel("Paste JSON");
  await page.getByText("Paste JSON text instead").click();
  await text.fill(JSON.stringify(original));
  await save(page);
  await page.getByText("Import another file").click();
  await page.getByText("Paste JSON text instead").click();
  const input = page.getByLabel(fileLabel);
  const review = page.getByRole("button", { name: "Review gear" });
  const alert = page.getByRole("alert").filter({ hasText: nonempty });
  await input.setInputFiles(file(Buffer.from("{")));
  await review.click();
  await expect(alert).toContainText("$");
  await input.setInputFiles(
    file(
      Buffer.from(
        JSON.stringify({ ...original, weapons: [{ ...weapon, rank: 8 }] })
      )
    )
  );
  await review.click();
  await expect(alert).toContainText("weapons[0].rank");
  await input.setInputFiles(
    file(Buffer.from(JSON.stringify({ ...original, schemaVersion: 999 })))
  );
  await review.click();
  await expect(alert).toContainText("schemaVersion");
  await input.setInputFiles(file(Buffer.alloc(10 * 1024 * 1024 + 1)));
  await review.click();
  await expect(alert).toContainText("10 MB");
  await input.setInputFiles([]);
  await text.fill("x");
  await text.evaluate((field: HTMLTextAreaElement) => {
    field.value = "界".repeat(3_500_000);
  });
  await review.click();
  await expect(alert).toContainText("10 MB");
  await expect(
    page.getByRole("button", { name: "Save in this browser" })
  ).toHaveCount(0);
  await page.getByText("Export JSON", { exact: true }).click();
  await page.getByRole("button", { name: "Imported on this device" }).click();
  expect(JSON.parse(await download(page))).toEqual(original);
});

for (const [format, warning] of [
  ["wutheringTools", "replaces the entire Wuthering Tools workspace"],
  ["tacetLab", "Complete overwrite only in an empty workspace"],
] as const) {
  test(`${format} shows losses before download and reopens in review`, async ({
    page,
  }) => {
    await page.getByText("Export JSON", { exact: true }).click();
    await page.getByLabel("Export format").selectOption(format);
    await page.getByRole("button", { name: "Prepare export" }).click();
    await expect(page.getByText(warning)).toBeVisible();
    await expect(page.getByText("Not included ·")).toContainText("echoes[0]");
    const ready = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JSON" }).click();
    await page.getByLabel("Import format").selectOption(format);
    await page.getByLabel(fileLabel).setInputFiles(await (await ready).path());
    await page.getByRole("button", { name: "Review gear" }).click();
    await page.locator("summary").filter({ hasText: "New" }).click();
    await expect(
      page.getByRole("heading", { name: "New resonator · Mortefi" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save in this browser" })
    ).toBeEnabled();
  });
}

test("external conversion errors retain the Rust field path", async ({
  page,
}) => {
  await page.getByLabel("Import format").selectOption("wutheringTools");
  await page.getByText("Paste JSON text instead").click();
  await page.getByLabel("Paste JSON").fill('{"meta":{"version":"99"}}');
  await page.getByRole("button", { name: "Review gear" }).click();
  await expect(page.getByText("meta.version", { exact: false })).toBeHidden();
  await page.getByText("Error details").click();
  await expect(
    page.getByText("meta.version · Expected Wuthering Tools backup version 11")
  ).toBeVisible();
});

test("record limits apply before matching and review shows one page at a time", async ({
  page,
}) => {
  const input = page.getByLabel(fileLabel);
  const review = page.getByRole("button", { name: "Review gear" });
  const data = (count: number) =>
    file(
      Buffer.from(
        JSON.stringify({
          ...build,
          echoes: [],
          resonators: [],
          weapons: Array.from({ length: count }, () => ({
            ...weapon,
            instanceId: crypto.randomUUID(),
            equippedBy: null,
          })),
        })
      )
    );
  await input.setInputFiles(data(4001));
  await review.click();
  await expect(page.getByText("Import up to 4,000 records")).toBeVisible();
  await input.setInputFiles(data(51));
  await review.click();
  await page.locator("summary").filter({ hasText: "New" }).click();
  const rows = page.getByRole("heading", { name: "New weapon" });
  await expect(rows).toHaveCount(50);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(rows).toHaveCount(1);
});
