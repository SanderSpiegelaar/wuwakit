import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import type { MultiTeamResult } from "../../../packages/shared-types/src/generated/MultiTeamResult";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { distinctEchoes } from "./support/echoes";
import { parity_bundle, Session } from "./wasm";

async function replace(page: Page, document: unknown) {
  await page.getByLabel("Import fixture").setInputFiles({
    name: "account.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(document)),
  });
}

async function open(
  page: Page,
  baseURL: string | undefined,
  document: unknown,
  body = parity_bundle(),
  plan = "1|2,1503,1306,1204"
) {
  const { user } = await setup(page.context(), baseURL);
  await publishBundle(
    user,
    page,
    "https://assets.example/teams.json",
    body,
    "4.0.0-1"
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ body: "null", contentType: "application/json" })
  );
  await page.goto(`/app/squads?squads=${encodeURIComponent(plan)}`);
  await replace(page, document);
}

const find = "Find squad gear";
const crit = /CRIT RATE/u;
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

test("one trio gets distinct Echoes and a new inventory replaces the moves", async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL, account);
  await page.getByRole("button", { name: find }).press("Enter");
  await expect(page.getByText("Scenario · team")).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: crit })
  ).toHaveCount(1);
  await expect(page.getByText("Current DPS")).toBeVisible();
  await expect(page.getByText("Proposed DPS")).toBeVisible();
  async function capture(width: number) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: test.info().outputPath(`team-gear-${width}.png`),
      fullPage: true,
    });
  }
  await capture(1440);
  await capture(768);
  await capture(390);
  await capture(320);
  await replace(page, { ...account, echoes: [] });
  await expect(page.getByText("Keep your current gear.")).toBeVisible();
  await expect(page.getByText(crit)).toHaveCount(0);
});

test("the saved Echo cost limit applies to every member", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("wuwakit_echo_cost_limit", "0")
  );
  await open(page, baseURL, account);
  await expect(page.getByText("Echo cost limit 0 per Resonator")).toBeVisible();
  await page.getByRole("button", { name: find }).click();
  await expect(page.getByText("Proposed DPS")).toBeVisible();
  await expect(page.getByText(crit)).toHaveCount(0);
});

test("a change during search hides moves and links to the incomplete member", async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL, { ...account, echoes: distinctEchoes(30) });
  await page.getByRole("button", { name: find }).click();
  await expect(page.getByText("Searching…")).toBeVisible();
  await replace(page, {
    ...account,
    resonators: account.resonators.map((r) =>
      r.resonatorId === 1306 ? { resonatorId: 1306 } : r
    ),
  });
  await expect(page.getByText("Outdated")).toBeVisible();
  await expect(page.getByText("Moves to make in game")).toHaveCount(0);
  await page.getByRole("link", { name: "Check details for Augusta" }).click();
  await expect(
    page.getByRole("button", { name: "Check details" })
  ).toBeVisible();
});

test("Rust identifies the squad whose floor is impossible", async ({
  page,
  baseURL,
}) => {
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  for (const defaults of bundle.resonatorDefaults) {
    defaults.energyRegenFloorPct = 999;
  }
  await open(page, baseURL, account, JSON.stringify(bundle));
  await page.getByRole("button", { name: find }).click();
  await expect(page.getByText("Squad 2 · Impossible")).toBeVisible();
});

test("two disjoint scenarios compete for a single Echo and use Rust's weighted total", async ({
  page,
  baseURL,
}) => {
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  const team = bundle.scenarios.find((s) => s.id === "team");
  if (!team) {
    throw new Error("Missing team");
  }
  const second = "other";
  const copy = (id: number) => id + 10_000;
  for (const r of [...bundle.entities.resonators]) {
    bundle.entities.resonators.push({
      ...r,
      id: copy(r.id),
      entity: {
        ...r.entity,
        slug: `copy-${r.id}`,
        effects: [],
        names: { en: `Second ${r.entity.names.en}` },
      },
    });
  }
  bundle.scenarios.push({
    ...team,
    id: second,
    resonatorIds: team.resonatorIds.map(copy),
    hits: team.hits.map((hit) => ({
      ...hit,
      resonatorId: copy(hit.resonatorId),
    })),
  });
  for (const d of [...bundle.resonatorDefaults]) {
    bundle.resonatorDefaults.push({
      ...d,
      resonatorId: copy(d.resonatorId),
      scenarioId: second,
    });
  }
  const doc = {
    ...account,
    echoes: account.echoes.slice(0, 1),
    weapons: [
      ...account.weapons,
      ...account.weapons.map((w) => ({
        ...w,
        instanceId: randomUUID(),
        equippedBy: copy(w.equippedBy),
      })),
    ],
    resonators: [
      ...account.resonators,
      ...account.resonators.map((r) => ({
        ...r,
        resonatorId: copy(r.resonatorId),
      })),
    ],
  };
  const body = JSON.stringify(bundle);
  const session = new Session(body);
  session.loadAccount(
    JSON.stringify(doc),
    Uint32Array.from(doc.resonators.map((r) => r.resonatorId))
  );
  session.start(
    JSON.stringify({
      kind: "teamSearch",
      squads: ["team", second].map((scenario, index) => ({
        scenario,
        weight: index + 1,
        stage: null,
        overrides: [],
      })),
    })
  );
  expect(session.step(100_000)).toBe(true);
  const result: MultiTeamResult = session.result();
  session.free();
  if (result.outcome !== "found") {
    throw new Error(result.outcome);
  }
  await open(page, baseURL, doc, body, "1,1306,1204,1503|2,11306,11204,11503");
  await page.getByRole("button", { name: find }).click();
  await expect(
    page.getByText(`Weighted total · ${format.format(result.weightedDps)} DPS`)
  ).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: crit })
  ).toHaveCount(1);
  await Promise.all(
    result.squads.map(async (row) => {
      const scenario = row.team.includes(1306) ? "team" : second;
      await expect(
        page
          .getByText(`Scenario · ${scenario}`)
          .locator("..")
          .getByText("Proposed DPS")
          .locator("..")
      ).toContainText(format.format(row.optimalConflictFreeDps));
    })
  );
});

test("an unobserved Echo owner and current damage stay unknown", async ({
  page,
  baseURL,
}) => {
  const echoes = account.echoes.map(({ equippedBy: _owner, ...item }) => item);
  await open(page, baseURL, { ...account, echoes });
  await page.getByRole("button", { name: find }).click();
  await expect(page.getByText("Current DPS").locator("..")).toContainText(
    "Unknown"
  );
  await expect(
    page.getByRole("listitem").filter({ hasText: crit })
  ).toContainText("Unknown");
});

test("stopping an active search never claims an impossible assignment", async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL, { ...account, echoes: distinctEchoes(35) });
  await page.getByRole("button", { name: find }).click();
  await page.getByRole("button", { name: "Stop search" }).click();
  await expect(page.getByText("Stopped early")).toBeVisible();
  await expect(page.getByText("Impossible")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Search again" })
  ).toBeEnabled();
});
