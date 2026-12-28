import { ok } from "node:assert/strict";
import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import type { WosDocument } from "../../../packages/shared-types/src/generated/WosDocument";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { watchKey } from "./support/key-leak";
import { parity_bundle } from "./wasm";

const lockedLabel = /^Locked ·/u;
const key = "synthetic+planner/only=";
const baseUrl = "https://planner.example/v1";
function stream(ref: string) {
  const farming = ref.startsWith("budget");
  const content = JSON.stringify({
    elements: farming
      ? [
          { heading: "Finish the upgrade", parts: [{ ref }] },
          { heading: "Invented", parts: [{ text: "Gain 87%" }] },
        ]
      : [
          {
            candidate: "topUnrolledEchoCandidates[1]",
            action: "keep",
            reasons: [ref],
          },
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
  return `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
}

test("preview, request, stop and invalidate checked farming and cleanup advice", async ({
  page,
  context,
  baseURL,
}) => {
  const assertPrivate = await watchKey(page, key, [new URL(baseUrl)]);
  const { user, refreshAll } = await setup(context, baseURL);
  await publishBundle(
    user,
    page,
    "https://assets.example/plan.json",
    parity_bundle(),
    "4.0.0-1"
  );
  const gear = account as WosDocument;
  const [first, second] = gear.echoes;
  ok(first && second);
  const id = await user.run(async (ctx) => {
    const owner = await requireUserId(ctx);
    await Promise.all(
      gear.resonators.map((r) =>
        ctx.db.insert("resonators", accountRow(owner, r))
      )
    );
    await Promise.all(
      gear.weapons.map((w) => ctx.db.insert("weapons", accountRow(owner, w)))
    );
    await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        ctx.db.insert(
          "echoes",
          accountRow(owner, {
            ...first,
            instanceId: `00000000-0000-4000-8000-00000000001${i}`,
            substats: [...(first.substats ?? []), { key: "hp_flat", value: 7 }],
          })
        )
      )
    );
    await ctx.db.insert("echoes", accountRow(owner, second));
    return ctx.db.insert(
      "echoes",
      accountRow(owner, { ...first, locked: true })
    );
  });
  const prompts: string[] = [];
  let release: () => void = () => undefined;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`${baseUrl}/**`, async (route) => {
    const request = route.request();
    expect(request.postData()).not.toContain(key);
    prompts.push(request.postDataJSON().messages.at(-1).content);
    if (prompts.length === 3) {
      await hold;
    }
    await route.fulfill({
      contentType: "text/event-stream",
      body: stream(
        prompts.length === 1
          ? "budget.schedule[1].waveplates"
          : "topUnrolledEchoCandidates[1].fullTuning.upgradeProbability"
      ),
    });
  });
  await page.goto("/app/planner");
  const start = page.getByRole("button", { name: "Start", exact: true });
  await expect(
    page.getByRole("link", { name: "Set up a provider" })
  ).toHaveAttribute("href", "/provider");
  await expect(start).toBeDisabled();
  await page.evaluate(
    (config) => {
      localStorage.setItem("wuwakit_byok_v1", JSON.stringify(config));
      window.dispatchEvent(
        new StorageEvent("storage", { key: "wuwakit_byok_v1" })
      );
    },
    { provider: "Custom", model: "mock", apiKey: key, baseUrl }
  );
  const preview = page.getByText("Preview account data");
  await preview.click();
  const body = page.locator("pre");
  const farming = await body.innerText();
  expect(farming).not.toContain(key);
  expect(prompts).toEqual([]);
  await start.click();
  const advice = page.getByRole("region", { name: "Provider advice" });
  await expect(advice).toContainText("Augusta (80 Waveplates)");
  expect(prompts).toEqual([farming]);
  await expect(advice).not.toContainText("87%");
  await expect(advice).not.toContainText("Discard");
  // The incomplete Echo belongs to the cleanup case. Farming requires valid gear.
  await user.run(async (ctx) => {
    const owner = await requireUserId(ctx);
    await ctx.db.insert(
      "echoes",
      accountRow(owner, {
        ...first,
        instanceId: "00000000-0000-4000-8000-000000000022",
        sonataId: 9999,
      })
    );
  });
  await refreshAll();
  await page.getByLabel("Echo bag cleanup").check();
  await expect(
    page.getByText("Lock unknown · treated as locked", { exact: false })
  ).toBeVisible();
  await expect(
    page.getByText("Skipped 1 Echo with missing or invalid details.", {
      exact: false,
    })
  ).toBeVisible();
  await expect(page.getByText(lockedLabel)).toBeVisible();
  await preview.click();
  const cleanup = await body.innerText();
  expect(cleanup).not.toContain(key);
  expect(prompts).toHaveLength(1);
  await preview.click();
  await start.click();
  await expect(advice).toContainText(
    "Verina (estimated 10.9% upgrade probability)"
  );
  await expect(advice).not.toContainText("Discard");
  expect(prompts).toEqual([farming, cleanup]);
  for (const width of [1440, 768, 390, 320]) {
    // biome-ignore lint/performance/noAwaitInLoops: Resize a single page in order.
    await page.setViewportSize({ width, height: 1050 });
    await page.screenshot({
      path: test.info().outputPath(`planner-${width}.png`),
      fullPage: true,
      style: 'nextjs-portal, input[type="file"] { display: none }',
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(width);
  }
  await user.run((ctx) => ctx.db.patch(id, { locked: false }));
  await refreshAll();
  await expect(
    page.getByText("Outdated advice hidden", { exact: false })
  ).toBeVisible();
  await expect(advice).toHaveCount(0);
  await start.click();
  await expect.poll(() => prompts.length).toBe(3);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  release();
  await expect(page.getByText("Stopped.", { exact: false })).toBeVisible();
  await assertPrivate();
});

test("missing squad details disable Start until the account is complete", async ({
  page,
  context,
  baseURL,
}) => {
  const { user, refreshAll } = await setup(context, baseURL);
  await publishBundle(
    user,
    page,
    "https://assets.example/plan.json",
    parity_bundle(),
    "4.0.0-1"
  );
  const [augusta, ...rest] = (account as WosDocument).resonators;
  ok(augusta);
  await user.run(async (ctx) => {
    const owner = await requireUserId(ctx);
    await Promise.all(
      rest.map((r) => ctx.db.insert("resonators", accountRow(owner, r)))
    );
    await Promise.all(
      (account as WosDocument).weapons.map((w) =>
        ctx.db.insert("weapons", accountRow(owner, w))
      )
    );
  });
  await page.addInitScript(
    (url) =>
      localStorage.setItem(
        "wuwakit_byok_v1",
        JSON.stringify({
          provider: "Custom",
          model: "mock",
          baseUrl: url,
          apiKey: "",
        })
      ),
    baseUrl
  );
  await page.route(`${baseUrl}/**`, (route) => route.abort());
  await page.goto("/app/planner");
  const start = page.getByRole("button", { name: "Start", exact: true });
  await expect(
    page.getByText(
      "Add levels, Forte details and an equipped weapon for Augusta."
    )
  ).toBeVisible();
  await expect(start).toBeDisabled();
  await user.run(async (ctx) =>
    ctx.db.insert("resonators", accountRow(await requireUserId(ctx), augusta))
  );
  await refreshAll();
  await expect(start).toBeEnabled();
  await expect(page.getByText("80 Waveplates", { exact: true })).toBeVisible();
  for (const width of [1440, 768, 390, 320]) {
    // biome-ignore lint/performance/noAwaitInLoops: Resize a single page in order.
    await page.setViewportSize({ width, height: 1050 });
    await page.screenshot({
      path: test.info().outputPath(`planner-${width}.png`),
      fullPage: true,
      style: 'nextjs-portal, input[type="file"] { display: none }',
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(width);
  }
  await page.getByLabel("Echo bag cleanup").check();
  await expect(
    page.getByText("Add a five-star Echo", { exact: false })
  ).toBeVisible();
  await expect(start).toBeDisabled();
});
