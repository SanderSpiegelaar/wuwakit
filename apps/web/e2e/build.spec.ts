import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import expected from "../../../crates/wuwa-wasm/tests/parity/expected.json" with {
  type: "json",
};
import requests from "../../../crates/wuwa-wasm/tests/parity/requests.json" with {
  type: "json",
};
import type { EchoRolls } from "../../../packages/shared-types/src/generated/EchoRolls";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import { statParts } from "../src/app/(app)/echoes/display";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { distinctEchoes } from "./support/echoes";
import { parity_bundle, Session } from "./wasm";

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
const statsRow = /^Stats/u;
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
});
const share = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});

async function open(
  page: Page,
  baseURL?: string,
  body = parity_bundle(),
  document: unknown = equipped
) {
  const context = page.context();
  const { user } = await setup(context, baseURL);
  const url = "https://assets.example/build.json";
  await publishBundle(user, page, url, body, "4.0.0-1");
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
  await expect(
    page.getByRole("heading", { name: "Same DPS for Augusta" })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Keep your current build" })
  ).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    page.locator("summary").filter({ hasText: "Scenario · augusta" })
  ).toBeFocused();
  await expect(
    page.getByText(`${whole.format(expected.search.proposedDps)} DPS`, {
      exact: true,
    })
  ).toHaveCount(2);
  await page.keyboard.press("Tab");
  await expect(
    page.locator("summary").filter({ hasText: statsRow })
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Scenario" })).toBeFocused();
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
    await expect(
      page
        .locator("summary")
        .filter({ hasText: `Scenario · ${scenarios.get(id)}` })
    ).toBeVisible();
    await expect(
      page.locator("section").getByText("New", { exact: true }).locator("..")
    ).toContainText(`${whole.format(result.proposedDps)} DPS`);
    await page.locator("summary").filter({ hasText: statsRow }).click();
    await expect(
      page.getByRole("row").filter({ hasText: "ATK" }).getByRole("cell").last()
    ).toHaveText(format.format(sheet.proposed.atk));
    await page.locator("summary").filter({ hasText: statsRow }).click();
  }
  await page.getByRole("combobox", { name: "Scenario" }).selectOption("team");
  await expect(page.getByText("Scenario · team")).toBeVisible();
  await page.getByRole("combobox", { name: "Loadout" }).selectOption("weapon");
  await page.getByLabel("Energy Regen floor").fill("155");
  await page.locator("summary").filter({ hasText: "Bottlenecks" }).click();
  await expect(page.getByText("Energy Regen bottleneck")).toBeVisible();
  await expect(page.getByText("Missing teammate build")).toHaveCount(0);
  session.free();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(375);
  await page.getByLabel("Echo cost limit").selectOption("10");
  await page.getByLabel("Energy Regen floor").fill("999");
  await page.getByLabel("Crit. Rate floor").fill("1");
  await expect(
    page.getByText("We checked every combination allowed")
  ).toBeVisible();
  await expect
    .poll(() => new URL(page.url()).searchParams.get("crit"))
    .toBe("1");
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
    resonator: "1503",
    er: "999",
    crit: "1",
  });
  await page.reload();
  await page.locator("summary").filter({ hasText: "Minimum stats" }).click();
  await expect(page.getByLabel("Echo cost limit")).toHaveValue("10");
  await expect(
    page.getByText("We checked every combination allowed")
  ).toBeVisible();
});

test("damage table matches Rust for the current and proposed build", async ({
  page,
  baseURL,
}) => {
  const select = await open(page, baseURL);
  await select.selectOption("1306");
  await expect(
    page.getByRole("heading", { name: "Same DPS for Augusta" })
  ).toBeVisible();
  const session = new Session(parity_bundle());
  session.loadAccount(JSON.stringify(equipped), new Uint32Array([1306]));
  const request = JSON.stringify(requests.search);
  session.start(request);
  expect(session.step(1024)).toBe(true);
  const result = session.result();
  const sheet = session.comparison(request, JSON.stringify(result.loadout));
  session.free();
  await page
    .locator("summary")
    .filter({ hasText: "Where DPS comes from" })
    .click();
  const section = page
    .locator("details")
    .filter({ hasText: "Where DPS comes from" });
  const skillLabel = (skill: { kind: string; value: string }) => {
    if (skill.kind === "category") {
      return skill.value;
    }
    const labels: Record<string, string> = {
      normal: "Basic Attack",
      skill: "Resonance Skill",
      circuit: "Forte Circuit",
      liberation: "Resonance Liberation",
      intro: "Intro Skill",
    };
    return labels[skill.value] ?? skill.value;
  };
  const sides = [
    { build: sheet.current, column: 0 },
    { build: sheet.proposed, column: 1 },
  ].filter((side) => side.build !== null) as {
    build: {
      skills: { skill: { kind: string; value: string }; damage: number }[];
      resonators: { dps: number; damage: number }[];
    };
    column: number;
  }[];
  for (const { build, column } of sides) {
    const total = build.resonators.reduce((sum, row) => sum + row.damage, 0);
    for (const skill of build.skills) {
      const row = section
        .getByRole("row")
        .filter({ hasText: skillLabel(skill.skill) });
      const cell = row.getByRole("cell").nth(column);
      // biome-ignore lint/performance/noAwaitInLoops: Check each rendered attack row.
      await expect(cell).toContainText(
        share.format(total > 0 ? skill.damage / total : 0)
      );
      await expect(cell).toContainText(`${format.format(skill.damage)} damage`);
    }
  }
  await expect(section).toContainText(
    `${whole.format(sheet.proposed.resonators[0].dps)} DPS`
  );
});

test("roll quality table matches Rust roll places", async ({
  page,
  baseURL,
}) => {
  const select = await open(page, baseURL);
  await select.selectOption("1306");
  await expect(
    page.getByRole("heading", { name: "Same DPS for Augusta" })
  ).toBeVisible();
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  const session = new Session(parity_bundle());
  session.loadAccount(JSON.stringify(equipped), new Uint32Array([1306]));
  const request = JSON.stringify(requests.search);
  session.start(request);
  expect(session.step(1024)).toBe(true);
  const result = session.result();
  const sheet = session.comparison(request, JSON.stringify(result.loadout));
  session.free();
  await page.locator("summary").filter({ hasText: "Roll quality" }).click();
  const section = page.locator("details").filter({ hasText: "Roll quality" });
  let known = 0;
  let upper = 0;
  const checks: Promise<void>[] = [];
  sheet.rolls.forEach((echo: EchoRolls, index: number) => {
    const echoName =
      bundle.entities.echoes.find((row) => row.id === echo.echoId)?.entity.names
        .en || `#${echo.echoId}`;
    checks.push(
      expect(section.locator("tbody").nth(index)).toContainText(echoName)
    );
    for (const roll of echo.rolls) {
      const [name, value] = statParts(roll);
      const label = roll.tier
        ? `${roll.tier.position} of ${roll.tier.total}`
        : "Unknown";
      if (roll.tier) {
        known += 1;
        if (roll.tier.position * 2 > roll.tier.total + 1) {
          upper += 1;
        }
      }
      checks.push(
        (async () => {
          const row = section
            .locator("tbody")
            .nth(index)
            .getByRole("row")
            .filter({ hasText: name });
          await expect(row).toContainText(String(value));
          await expect(row).toContainText(label);
        })()
      );
    }
  });
  await Promise.all(checks);
  await expect(section).toContainText(
    `${upper} of ${known} known ${known === 1 ? "roll is" : "rolls are"} in the upper half of their possible values.`
  );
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
    page.getByText(`${format.format(session.result().score)} points`)
  ).toBeVisible();
  session.free();
  await expect(
    page.getByRole("heading", { name: "Stat-weight score for Verina" })
  ).toBeVisible();
  await expect(page.getByText("DPS")).toHaveCount(0);
  await expect(page.getByText("No current comparison")).toBeVisible();
  await page.locator("summary").filter({ hasText: "Bottlenecks" }).click();
  await expect(page.getByText("Squad bottlenecks unavailable")).toBeVisible();
  await expect(page.getByText("Missing gear observations")).toBeVisible();
  await select.selectOption("1204");
  await expect(page.getByText("Builds unavailable")).toBeVisible();
});

function interceptSearch(mode: "hold" | "changeMain") {
  window.Worker = class extends Worker {
    constructor(url: URL | string, options?: WorkerOptions) {
      super(url, options);
      this.addEventListener("message", (event) => {
        if (mode === "changeMain") {
          const ids = event.data?.value?.result?.loadout?.echoInstanceIds;
          if (ids) {
            [ids[0], ids[1]] = [ids[1], ids[0]];
          }
          return;
        }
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
}

test("a new floor cancels the old answer and distinguishes shortlist exhaustion", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(interceptSearch, "hold" as const);
  const select = await open(page, baseURL, parity_bundle(), {
    ...equipped,
    echoes: distinctEchoes(24),
  });
  await select.selectOption("1306");
  await expect(page.locator("body")).toHaveAttribute("data-held", "yes");
  await page.locator("summary").filter({ hasText: "Minimum stats" }).click();
  await page.getByLabel("Energy Regen floor").fill("999");
  const empty = page.getByText("No build on the shortlist");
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
  await page.getByLabel("Energy Regen floor").fill("0");
  await expect(page.getByText("Best build we checked")).toBeVisible();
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
  await page.locator("summary").filter({ hasText: "Full build" }).click();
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
  await page
    .locator("summary")
    .filter({ hasText: "Thunderflare Dominion" })
    .click();
  await page.getByRole("checkbox", { name: "Mark done" }).check();
  await expect(page.getByRole("checkbox", { name: "Mark done" })).toBeChecked();
  await page.locator("summary").filter({ hasText: "Full build" }).click();
  await page.locator("summary").filter({ hasText: "Bottlenecks" }).click();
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

test("the gain and borrowed Echoes reflect the selected loadout", async ({
  page,
  baseURL,
}) => {
  const select = await open(page, baseURL, parity_bundle(), {
    ...equipped,
    echoes: account.echoes.map((echo, i) => ({
      ...echo,
      equippedBy: i === 0 ? 1204 : null,
      equippedSlot: i === 0 ? 1 : undefined,
    })),
  });
  await select.selectOption("1306");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    `${oneDecimal.format(expected.search.current.dpsGainPct)}% more DPS`
  );
  await expect(
    page.getByRole("heading", { name: "Change 2 Echoes" })
  ).toBeVisible();
  await expect(page.getByText("Their build will change.")).toBeVisible();
  await expect(page.getByText("Not equipped.")).toBeVisible();
  await page
    .locator("summary")
    .filter({ hasText: "Their build will change." })
    .click();
  await expect(page.locator("details[open]")).toContainText(
    "Sonata · Crown of Valor"
  );
  await page.getByRole("checkbox", { name: "Mark done" }).check();
  await page.reload();
  await page
    .locator("summary")
    .filter({ hasText: "Their build will change." })
    .click();
  await expect(
    page.getByRole("checkbox", { name: "Mark done" })
  ).not.toBeChecked();
});

test("only a change of main Echo counts when equipped copies move slots", async ({
  page,
  baseURL,
}) => {
  // The parity Echoes tie, so Rust normally keeps their current order.
  await page.addInitScript(interceptSearch, "changeMain" as const);
  const select = await open(page, baseURL);
  await select.selectOption("1306");
  await expect(
    page.getByRole("heading", { name: "Change 1 Echo", exact: true })
  ).toBeVisible();
  await expect(
    page.getByText("Keep the old main Echo in another slot.")
  ).toBeVisible();
  await expect(page.locator("main li details")).toHaveCount(1);
});
