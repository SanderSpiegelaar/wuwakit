import { ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import account from "../../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import type { GameDataBundle } from "../../../../packages/shared-types/src/generated/GameDataBundle";
import type { WosDocument } from "../../../../packages/shared-types/src/generated/WosDocument";
import { parity_bundle } from "../wasm";

const site = "http://127.0.0.1:13322";

async function post(page: Page, path: string, token: string, data: unknown) {
  const response = await page.request.post(site + path, {
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(response.status(), `${path} ${await response.text()}`).toBe(200);
}

export function plannerBundle() {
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
  return JSON.stringify(bundle);
}

export function completeEchoes(
  first: WosDocument["echoes"][number]
): WosDocument["echoes"] {
  return Array.from({ length: 4 }, (_, i) => ({
    ...first,
    instanceId: `00000000-0000-4000-8000-00000000001${i}`,
    substats: [...(first.substats ?? []), { key: "hp_flat", value: 7 }],
  }));
}

async function ingest(page: Page) {
  const secret = process.env.PLANNER_INGEST;
  ok(secret);
  const body = plannerBundle();
  const gameDataUrl = "https://assets.example/plan.json";
  await page.route(gameDataUrl, (route) =>
    route.fulfill({
      body,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
    })
  );
  const version = "4.0.0-1";
  await post(page, "/api/ingest/batch", secret, {
    table: "gameVersions",
    rows: [
      {
        version,
        releasedAt: 1,
        gameDataUrl,
        gameDataHash: createHash("sha256").update(body).digest("hex"),
      },
    ],
  });
  await post(page, "/api/ingest/activate", secret, { version });
}

function change(kind: string, id: string, record: unknown) {
  return { op: "upsert", kind, id, record };
}

export async function connect(page: Page) {
  await ingest(page);
  const session = await page.request.post(`${site}/test/session`, {
    headers: { "X-Browser-Test": "1" },
  });
  expect(session.status()).toBe(200);
  await page.context().addCookies(await session.json());
  await page.goto("/devices");
  const pair = page.getByRole("button", { name: "Pair a PC" });
  await expect(pair).toBeVisible();
  await pair.click();
  const name = page.getByLabel("Device name");
  await name.fill("Planner PC");
  await name.press("Enter");
  const token = await page.locator("code").innerText();
  const sync = (changes: unknown[]) =>
    post(page, "/api/sync/diff", token, {
      schemaVersion: 1,
      patch: account.patch,
      batchId: crypto.randomUUID(),
      changes,
    });
  const [first, second] = (account as WosDocument).echoes;
  const [augusta, ...rest] = account.resonators;
  ok(first && second && augusta);
  const { normal: _, ...forte } = augusta.forte;
  await sync([
    ...[{ ...augusta, forte }, ...rest].map((r) =>
      change("resonator", String(r.resonatorId), r)
    ),
    ...account.weapons.map((w) => change("weapon", w.instanceId, w)),
    change("echo", first.instanceId, { ...first, locked: true }),
    change("echo", second.instanceId, second),
    ...completeEchoes(first).map((echo) =>
      change("echo", echo.instanceId, echo)
    ),
  ]);
  await post(page, "/api/sync/pulls", token, {
    schemaVersion: 1,
    coverage: [
      {
        cardPoolType: 1,
        lastImportAt: Date.UTC(2026, 10, 3),
        lastImportOutcome: "complete",
      },
    ],
    pulls: [
      {
        cardPoolType: 1,
        pullHash: "1".repeat(64),
        pulledAt: Date.UTC(2026, 10, 3),
        timeOrdinal: 0,
        rawServerTime: "2026-11-03 08:00:00",
        serverRegion: "Asia",
        qualityLevel: 4,
        resourceId: 1103,
        name: "Baizhi",
      },
    ],
  });
  return {
    complete: () =>
      sync([change("resonator", String(augusta.resonatorId), augusta)]),
    unlock: () =>
      sync([change("echo", first.instanceId, { ...first, locked: false })]),
    id: first.instanceId,
  };
}

// Synthetic cycle shared by the in-memory and loopback acceptance backends.
export function testCycle(now: number) {
  return {
    mode: "tower_of_adversity" as const,
    cycleId: "synthetic",
    startsAt: now - 120_000,
    endsAt: now + 120_000,
    startsBasis: "utc" as const,
    endsBasis: "utc" as const,
    buffsJson: JSON.stringify(["Test floor · Faster attacks"]),
    stagesJson: JSON.stringify({
      "Test floor": {
        enemyLevel: 90,
        enemyBaseDef: 800,
        resistances: { electro: 35, fusion: 0, spectro: 10 },
      },
      "Unknown floor": { resistances: { fusion: 0 } },
    }),
  };
}

export async function activateCycle(page: Page) {
  const secret = process.env.PLANNER_INGEST;
  ok(secret);
  await post(page, "/api/ingest/batch", secret, {
    table: "endgameCycles",
    rows: [testCycle(Date.now())],
  });
}
