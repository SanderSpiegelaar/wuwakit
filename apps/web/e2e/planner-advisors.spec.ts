import { ok } from "node:assert/strict";
import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import type { WosDocument } from "../../../packages/shared-types/src/generated/WosDocument";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { watchKey } from "./support/key-leak";
import { parity_bundle } from "./wasm";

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
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  bundle.convene.pools = [
    {
      cardPoolType: 1,
      name: "Featured Resonator",
      itemKind: "resonator",
      guarantee: "fifty_fifty_then_featured",
      fiveStarPityPulls: 80,
    },
  ];
  await publishBundle(
    user,
    page,
    "https://assets.example/pulls.json",
    JSON.stringify(bundle),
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
    const chunk = {
      id: "m",
      object: "chat.completion.chunk",
      created: 1,
      model: "mock",
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content },
          finish_reason: "stop",
        },
      ],
    };
    await route.fulfill({
      contentType: "text/event-stream",
      body: `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`,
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
