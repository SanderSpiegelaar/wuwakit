import { ok } from "node:assert/strict";
import type { Page } from "@playwright/test";
import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import type { WosDocument } from "../../../packages/shared-types/src/generated/WosDocument";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { watchKey } from "./support/key-leak";
import { plannerBundle, testCycle } from "./support/planner-account";
import { completion } from "./support/planner-stream";

const baseUrl = "https://planner.example/v1";
const key = "synthetic+pulls/only=";
const excluded =
  /pullHash|rawServerTime|playerId|userId|private pull|2026-|startsAt|endsAt|synthetic/u;
test("pull advice keeps gaps, unknown guarantee and lower-bound pity without a schedule", async ({
  page,
  context,
  baseURL,
}) => {
  const privateCheck = await watchKey(page, key, [new URL(baseUrl)]);
  const { user } = await setup(context, baseURL);
  await publishBundle(
    user,
    page,
    "https://assets.example/pulls.json",
    plannerBundle(),
    "4.0.0-1"
  );
  const [owned] = (account as WosDocument).resonators;
  ok(owned);
  await user.run(async (ctx) => {
    const userId = await requireUserId(ctx);
    const time = Date.UTC(2026, 10, 3);
    await ctx.db.insert("resonators", accountRow(userId, owned));
    await ctx.db.insert("conveneCoverage", {
      userId,
      cardPoolType: 1,
      lastImportAt: time,
      lastImportOutcome: "complete",
      gapEndsAt: time,
    });
    await Promise.all(
      [0, 1, 2].map((i) =>
        ctx.db.insert("convenePulls", {
          userId,
          cardPoolType: 1,
          pullHash: String(i).padStart(64, "0"),
          name: "private pull",
          resourceId: i + 1,
          qualityLevel: 4,
          timeOrdinal: i,
          pulledAt: time,
          rawServerTime: "2026-11-03 08:00:00",
          serverRegion: "Asia",
        })
      )
    );
  });
  await page.addInitScript(
    (config) => localStorage.setItem("wuwakit_byok_v1", JSON.stringify(config)),
    { provider: "Custom", model: "mock", baseUrl, apiKey: key }
  );
  const requests: string[] = [];
  await page.route(`${baseUrl}/**`, async (route) => {
    const req = route.request();
    expect(req.postData()).not.toMatch(excluded);
    requests.push(req.postDataJSON().messages.at(-1).content);
    const item = { target: "roster.targetIds[0]", pool: "conveneState[0]" };
    const content = JSON.stringify({
      elements: [
        { ...item, action: "completeHistory" },
        { ...item, action: "wait" },
        { ...item, action: "pullNow" },
      ],
    });
    await route.fulfill({
      contentType: "text/event-stream",
      body: completion(content),
    });
  });
  await page.goto("/app/planner");
  await expect(page.getByLabel("Endgame advice")).toBeDisabled();
  await page.getByLabel("Pull advice", { exact: true }).check();
  const start = page.getByRole("button", { name: "Start", exact: true });
  await expect(start).toBeDisabled();
  await page.getByRole("checkbox", { name: "Verina" }).check();
  await expect(
    page.getByText("No confirmed active banner is loaded.")
  ).toBeVisible();
  await expect(
    page.getByText("History gap · Older pulls are missing.")
  ).toBeVisible();
  await expect(
    page.getByText("At least 3 pulls toward pity · Featured guarantee: Unknown")
  ).toBeVisible();
  await page.getByText("Preview account data").click();
  const preview = await page.locator("pre").innerText();
  expect(preview).not.toMatch(excluded);
  expect(JSON.parse(preview)).toMatchObject({
    roster: { ownedIds: [1306], targetIds: [1503] },
    confirmedBanners: [],
    coverage: { poolsWithGaps: [1] },
    conveneState: [{ pity: 3, pityExact: false, guaranteed: null }],
  });
  expect(requests).toHaveLength(0);
  await page.getByText("Preview account data").click();
  await start.click();
  const advice = page.getByRole("region", { name: "Provider advice" });
  await expect(advice).toContainText("Complete your history first");
  await expect(advice).toContainText("Wait for a confirmed banner for Verina");
  await expect(advice).toContainText("Section hidden");
  await expect(advice).not.toContainText("Pull for Verina");
  expect(requests).toEqual([preview]);
  await privateCheck();
  for (const width of [1440, 768, 390, 320]) {
    // biome-ignore lint/performance/noAwaitInLoops: Resize a single page in order.
    await page.setViewportSize({ width, height: 1050 });
    await page.screenshot({
      path: test.info().outputPath(`planner-pulls-${width}.png`),
      fullPage: true,
      style: 'nextjs-portal, input[type="file"] { display: none }',
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(width);
  }
});

async function importGear(page: Page, solo: boolean) {
  const data = solo
    ? {
        ...account,
        resonators: account.resonators.slice(0, 1),
        weapons: account.weapons.slice(0, 1),
      }
    : account;
  await page.getByLabel("Import fixture").setInputFiles({
    name: "account.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
}

async function capture(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1050 });
  await page.screenshot({
    path: test.info().outputPath(`endgame-${width}.png`),
    fullPage: true,
    style: 'nextjs-portal, input[type="file"] { display: none }',
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    width
  );
}

async function review(page: Page, baseURL: string | undefined, solo: boolean) {
  const context = page.context();
  const privateCheck = await watchKey(page, key, [new URL(baseUrl)]);
  const { user } = await setup(context, baseURL);
  await publishBundle(
    user,
    page,
    "https://assets.example/endgame.json",
    plannerBundle(),
    "4.0.0-1"
  );
  const time = Date.UTC(2026, 11, 20, 12);
  await user.run((ctx) => ctx.db.insert("endgameCycles", testCycle(time)));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ body: "null", contentType: "application/json" })
  );
  await page.addInitScript(
    (config) => localStorage.setItem("wuwakit_byok_v1", JSON.stringify(config)),
    { provider: "Custom", model: "mock", baseUrl, apiKey: key }
  );
  const requests: string[] = [];
  await page.route(`${baseUrl}/**`, async (route) => {
    const req = route.request();
    requests.push(req.postDataJSON().messages.at(-1).content);
    const item = {
      cycle: "activeEndgame.towerOfAdversity",
      subject: solo ? "builds[0]" : "squadDiagnostics[0]",
      focus: "builds[0]",
    };
    await route.fulfill({
      contentType: "text/event-stream",
      body: completion(
        JSON.stringify({
          elements: [item, item, { ...item, focus: "Gain 9876%" }],
        })
      ),
    });
  });
  await page.clock.install({ time });
  await page.goto("/app/planner");
  await importGear(page, solo);
  const radio = page.getByLabel("Endgame advice");
  await radio.check();
  const start = page.getByRole("button", { name: "Start", exact: true });
  await page.getByText("Preview account data").click();
  const preview = await page.locator("pre").innerText();
  await page.getByText("Preview account data").click();
  expect(preview).not.toContain("Unknown floor");
  const data = JSON.parse(preview);
  expect(data.builds).toHaveLength(solo ? 1 : 3);
  expect(data.squadDiagnostics?.[0]?.stageBuffsNotCalculated).toBe(
    solo ? undefined : true
  );
  expect(preview.includes("recommendedSwaps")).toBe(!solo);
  expect(!!data.squadDiagnostics?.[0]?.recommendedSwaps.length).toBe(!solo);
  await start.click();
  const advice = page.getByRole("region", { name: "Provider advice" });
  await expect(advice).toContainText("Enemy electro resistance 35%");
  await expect(advice).toContainText(
    solo ? "Default scenario DPS" : "Conflict-free squad gear"
  );
  await expect(advice).toContainText("Section hidden");
  await expect(advice.getByText("Stage matchup")).toHaveCount(1);
  await expect(advice).not.toContainText("9876");
  expect(requests).toEqual([preview]);
  await page.clock.fastForward(60_000);
  await expect(advice).toContainText("Stage matchup");
  return { start, advice, privateCheck };
}
async function expire(page: Page) {
  await page.clock.fastForward(60_000);
  await expect(
    page.getByText("Unavailable. No active endgame cycle is loaded.")
  ).toBeVisible();
  await expect(page.getByLabel("Endgame advice")).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Start", exact: true })
  ).toBeDisabled();
  await expect(
    page.getByRole("region", { name: "Provider advice" })
  ).toHaveCount(0);
}

test("endgame explains one imported build without swaps and hides advice on account change", async ({
  page,
  baseURL,
}) => {
  const { privateCheck } = await review(page, baseURL, true);
  await importGear(page, false);
  await expect(
    page.getByText("Outdated advice hidden", { exact: false })
  ).toBeVisible();
  await expire(page);
  await privateCheck();
});

test("endgame verifies squad moves and hides advice on stage change and expiry", async ({
  page,
  baseURL,
}) => {
  const { privateCheck, start, advice } = await review(page, baseURL, false);
  await capture(page, 1440);
  await capture(page, 768);
  await capture(page, 390);
  await capture(page, 320);
  await page
    .getByRole("combobox", { name: "Stage", exact: true })
    .selectOption({ index: 1 });
  await expect(
    page.getByText("Outdated advice hidden", { exact: false })
  ).toBeVisible();
  await expect(start).toBeDisabled();
  await page
    .getByRole("combobox", { name: "Stage", exact: true })
    .selectOption({ index: 0 });
  await start.click();
  await expect(advice).toContainText("Stage matchup");
  await expire(page);
  await privateCheck();
});

test("a player can pick the server where a cycle has already started", async ({
  page,
  context,
  baseURL,
}) => {
  const { user } = await setup(context, baseURL);
  const bundle = JSON.parse(plannerBundle());
  bundle.convene.servers = [
    { serverId: "west", region: "Test West", utcOffsetMinutes: -300 },
    { serverId: "east", region: "Test East", utcOffsetMinutes: 480 },
  ];
  await publishBundle(
    user,
    page,
    "https://assets.example/servers.json",
    JSON.stringify(bundle),
    "4.0.0-1"
  );
  const time = Date.UTC(2026, 11, 20, 12);
  const hour = 3_600_000;
  await user.run((ctx) =>
    ctx.db.insert("endgameCycles", {
      ...testCycle(time),
      startsAt: time + 7 * hour,
      endsAt: time + 200 * hour,
      startsBasis: "server",
      endsBasis: "server",
    })
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ body: "null", contentType: "application/json" })
  );
  await page.clock.install({ time });
  await page.goto("/app/planner");
  await importGear(page, false);
  await expect(
    page.getByText("No active endgame cycle is loaded for Test West.", {
      exact: false,
    })
  ).toBeVisible();
  await expect(page.getByLabel("Endgame advice")).toBeDisabled();
  await page.getByLabel("Endgame server").selectOption("east");
  await page.getByLabel("Endgame advice").check();
  await expect(
    page.getByRole("combobox", { name: "Stage", exact: true })
  ).toContainText("Test floor");
});
