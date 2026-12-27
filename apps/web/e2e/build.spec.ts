import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import {
  initSync,
  parity_bundle,
  Session,
} from "../../../crates/wuwa-wasm/pkg/wuwakit_wasm.js";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import expected from "../../../crates/wuwa-wasm/tests/parity/expected.json" with {
  type: "json",
};
import requests from "../../../crates/wuwa-wasm/tests/parity/requests.json" with {
  type: "json",
};
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import { setup } from "./account-backend";
import { expect, test } from "./fixtures";

initSync({
  module: readFileSync(
    new URL(
      "../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
      import.meta.url
    )
  ),
});
const equipped = {
  ...account,
  weapons: account.weapons.map((weapon, i) => ({
    ...weapon,
    equippedBy: account.resonators[i]?.resonatorId,
  })),
  echoes: account.echoes.map((echo, i) => ({
    ...echo,
    equippedBy: 1306,
    equippedSlot: i + 1,
  })),
};
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

async function open(
  page: Page,
  baseURL?: string,
  body = parity_bundle(),
  document: unknown = equipped
) {
  const context = page.context();
  const { user } = await setup(context, baseURL);
  const url = "https://assets.example/build.json";
  await user.run((ctx) =>
    ctx.db.insert("gameVersions", {
      version: "4.0.0-1",
      isActive: true,
      releasedAt: 1,
      gameDataUrl: url,
      gameDataHash: createHash("sha256").update(body).digest("hex"),
    })
  );
  await page.route(url, (route) =>
    route.fulfill({
      body,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
    })
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ body: "null", contentType: "application/json" })
  );
  await page.goto("/builds");
  await page.getByLabel("Import fixture").setInputFiles({
    name: "account.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(document)),
  });
  return page.getByRole("combobox", { name: "Resonator" });
}

test("keyboard comparison at 375px matches Rust for the Phase 1 roster and restores limits", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const select = await open(page, baseURL);
  await select.focus();
  await page.keyboard.press("a");
  await expect(select).toHaveValue("1306");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Scenario" })).toBeFocused();
  await expect(page.getByText("augusta DPS change · 0%")).toBeVisible();
  await expect(
    page.getByText(
      `augusta DPS · ${format.format(expected.search.proposedDps)}`,
      { exact: true }
    )
  ).toHaveCount(2);
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  const scenarios = new Map(
    bundle.resonatorDefaults.map((d) => [d.resonatorId, d.scenarioId])
  );
  const session = new Session(parity_bundle());
  for (const entry of account.resonators) {
    const id = entry.resonatorId;
    session.loadAccount(JSON.stringify(equipped), new Uint32Array([id]));
    const request = JSON.stringify({ ...requests.search, resonatorId: id });
    session.start(request);
    expect(session.step(1024)).toBe(true);
    const result = session.result();
    const sheet = session.comparison(request, JSON.stringify(result.loadout));
    // biome-ignore lint/performance/noAwaitInLoops: Each selection replaces the previous comparison.
    await select.selectOption(String(id));
    const proposed = page.getByRole("article").last();
    await expect(proposed).toContainText(
      `${scenarios.get(id)} DPS · ${format.format(result.proposedDps)}`
    );
    await expect(proposed).toContainText(format.format(sheet.proposed.atk));
  }
  await page.getByRole("combobox", { name: "Scenario" }).selectOption("team");
  await expect(page.getByText("team DPS change")).toBeVisible();
  await page.getByRole("combobox", { name: "Loadout" }).selectOption("weapon");
  await page.getByLabel("ER floor").fill("155");
  await expect(page.getByText("ER bottleneck")).toBeVisible();
  await expect(page.getByText("Missing teammate build")).toHaveCount(0);
  session.free();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(375);
  await page.getByLabel("Echo cost limit").selectOption("10");
  await page.getByLabel("ER floor").fill("999");
  await page.getByLabel("Crit Rate floor").fill("1");
  await expect(page.getByText("Infeasible")).toBeVisible();
  await expect
    .poll(() => new URL(page.url()).searchParams.get("crit"))
    .toBe("1");
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
    resonator: "1503",
    er: "999",
    crit: "1",
  });
  await page.reload();
  await expect(page.getByLabel("Echo cost limit")).toHaveValue("10");
  await expect(page.getByText("Infeasible")).toBeVisible();
});

test("supports use stat weights and missing defaults are unsupported", async ({
  page,
  baseURL,
}) => {
  const data: GameDataBundle = JSON.parse(parity_bundle());
  data.resonatorDefaults = data.resonatorDefaults.filter(
    (r) => r.resonatorId !== 1204
  );
  const healer = data.resonatorDefaults.find((r) => r.resonatorId === 1503);
  if (!healer) {
    throw new Error("Missing Verina");
  }
  healer.score = { kind: "stat_weights", weights: { atk_flat: 1 } };
  const body = JSON.stringify(data);
  const unequipped = {
    ...account,
    weapons: account.weapons.map((weapon) => ({
      ...weapon,
      equippedBy: undefined,
    })),
  };
  const select = await open(page, baseURL, body, unequipped);
  await select.selectOption("1503");
  const session = new Session(body);
  session.loadAccount(JSON.stringify(unequipped), new Uint32Array([1503]));
  session.start(JSON.stringify({ ...requests.search, resonatorId: 1503 }));
  expect(session.step(1024)).toBe(true);
  session.start(
    JSON.stringify({ ...requests.verina, loadout: session.result().loadout })
  );
  expect(session.step(1024)).toBe(true);
  await expect(
    page.getByText(
      `Stat-weight score · ${format.format(session.result().score)}`
    )
  ).toBeVisible();
  session.free();
  await expect(page.getByText("DPS")).toHaveCount(0);
  await expect(page.getByText("Current build unavailable")).toBeVisible();
  await expect(page.getByText("Squad bottlenecks unavailable")).toBeVisible();
  await expect(page.getByText("Missing gear observations")).toBeVisible();
  await select.selectOption("1204");
  await expect(page.getByText("Unsupported Resonator")).toBeVisible();
});

test("a new floor cancels the old answer and distinguishes shortlist exhaustion", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(url: URL | string, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", (event) => {
          if (
            event.data?.value?.result?.outcome === "found" &&
            !document.body.dataset.held
          ) {
            event.stopImmediatePropagation();
            document.body.dataset.held = "yes";
            window.addEventListener(
              "release",
              () =>
                this.dispatchEvent(
                  new MessageEvent("message", { data: event.data })
                ),
              { once: true }
            );
          }
        });
      }
    };
  });
  const echoes = Array.from({ length: 24 }, () => ({
    ...account.echoes[0],
    instanceId: randomUUID(),
  }));
  const select = await open(page, baseURL, parity_bundle(), {
    ...equipped,
    echoes,
  });
  await select.selectOption("1306");
  await expect(page.locator("body")).toHaveAttribute("data-held", "yes");
  await page.getByLabel("ER floor").fill("999");
  const empty = page.getByText("Nothing found within the shortlist");
  await expect(empty).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("release")));
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
  );
  await expect(empty).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.getByLabel("ER floor").fill("0");
  await expect(page.getByText("Best within the shortlist")).toBeVisible();
});

test("equipped Echoes without slots appear in the current build", async ({
  page,
  baseURL,
}) => {
  const select = await open(page, baseURL, parity_bundle(), {
    ...equipped,
    echoes: equipped.echoes.map((e) => ({ ...e, equippedSlot: undefined })),
  });
  await select.selectOption("1306");
  const current = page.getByRole("article").first();
  await expect(current.getByText("Equipped · unknown slot")).toHaveCount(2);
  await expect(
    current.getByText("Nightmare: Aero Predator · Lv. 25")
  ).toHaveCount(2);
});

test("a better free copy shows Rust's weapon bottleneck and both levels", async ({
  page,
  baseURL,
}) => {
  const data: GameDataBundle = JSON.parse(parity_bundle());
  const [weapon] = equipped.weapons;
  const levels = data.entities.weapons.find(
    (w) => w.id === weapon?.weaponId
  )?.levels;
  if (!(weapon && levels?.[0])) {
    throw new Error("Missing weapon");
  }
  levels.unshift({ ...levels[0], level: 1, ascension: 0, baseAtkPoints: 40 });
  const document = {
    ...equipped,
    weapons: [
      { ...weapon, level: 1, ascension: 0 },
      ...equipped.weapons.slice(1),
      { ...weapon, instanceId: randomUUID(), equippedBy: null },
    ],
  };
  const body = JSON.stringify(data);
  const session = new Session(body);
  session.loadAccount(JSON.stringify(document), new Uint32Array([1306]));
  session.start(JSON.stringify(requests.bottlenecks));
  session.step(1024);
  const issue = session
    .result()
    .find(
      (item: { issue: string }) => item.issue === "SUBOPTIMAL_WEAPON_ASSIGNMENT"
    );
  session.free();
  const select = await open(page, baseURL, body, document);
  await select.selectOption("1306");
  await expect(page.getByText("Weapon bottleneck")).toContainText(
    `Thunderflare Dominion · Lv. 90 · Rank 1 · +${format.format(issue.deltaPct)}% ${requests.bottlenecks.squad.scenario} squad DPS`
  );
  await expect(page.getByRole("article").first()).toContainText(
    "Thunderflare Dominion · Lv. 1 · Rank 1"
  );
  await expect(page.getByRole("article").last()).toContainText(
    "Thunderflare Dominion · Lv. 90 · Rank 1"
  );
});
