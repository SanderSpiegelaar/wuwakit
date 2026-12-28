import type { Page } from "@playwright/test";
import { api } from "../../../convex/_generated/api";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";
import { parity_bundle } from "./wasm";

const moveLabel = /^Move .+ to$/u;
const time = Date.UTC(2026, 11, 20, 12);
const server = time + 3_600_000;
const path = "/app/squads";
const modes = [
  "tower_of_adversity",
  "whimpering_wastes",
  "doubled_pawns_matrix",
] as const;

async function open(
  page: Page,
  baseURL?: string,
  url = path,
  active = true,
  large = false,
  stageQuery?: { ready: Promise<void>; fail: boolean }
) {
  const { user, cycles } = await setup(page.context(), baseURL);
  Object.assign(cycles, stageQuery);
  const bundle: GameDataBundle = JSON.parse(parity_bundle());
  const imported = structuredClone(account);
  if (large) {
    const [first] = bundle.entities.resonators;
    const [record] = imported.resonators;
    if (!(first && record)) {
      throw new Error("Missing Resonator fixture");
    }
    for (let id = 2000; id < 2040; id += 1) {
      bundle.entities.resonators.push({
        ...first,
        id,
        entity: {
          ...first.entity,
          effects: [],
          slug: `test-${id}`,
          names: { en: `Test ${id}` },
          assetKeys: ["icons/test.svg"],
        },
      });
      imported.resonators.push({ ...record, resonatorId: id });
    }
    await page.route("https://assets.example/icons/test.svg", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><circle cx="22" cy="22" r="10" fill="white"/></svg>',
      })
    );
  }
  await publishBundle(
    user,
    page,
    "https://assets.example/squads.json",
    JSON.stringify(bundle),
    "4.0.0-1"
  );
  await user.run(async (ctx) => {
    await Promise.all(
      modes.map((mode) =>
        ctx.db.insert("endgameCycles", {
          mode,
          cycleId: "7",
          startsBasis: "server",
          endsBasis: "utc",
          startsAt: active ? server : server + 60_000,
          endsAt: time + 120_000,
          buffsJson: JSON.stringify(["Floor: Faster attacks"]),
          stagesJson: JSON.stringify({
            Floor: {
              enemyLevel: 90,
              ...(mode === "tower_of_adversity" && {
                resistances: { electro: 35, fusion: 0, spectro: 10 },
                enemyBaseDef: 800,
              }),
              otherEnemies: { Drake: { resistances: { glacio: 0 } } },
            },
          }),
        })
      )
    );
  });
  if (!large) {
    await page.route("**/api/auth/get-session*", (route) =>
      route.fulfill({ body: "null", contentType: "application/json" })
    );
  }
  await page.clock.install({ time });
  await page.goto(url);
  if (large) {
    await page.getByRole("button", { name: "Imported on this device" }).click();
  }
  await page.getByLabel("Import fixture").setInputFiles({
    name: "account.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(imported)),
  });
  await expect(page.getByLabel("Move Augusta to")).toBeVisible();
  return user;
}

function group(page: Page, index: number) {
  return page.getByRole("group", { name: `Squad ${index}`, exact: true });
}

test("drag and keyboard share the same two squads, stage and priority", async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL);
  const first = group(page, 1);
  const second = group(page, 2);
  await first.getByText("Stage and priority").click();
  await second.getByText("Stage and priority").click();
  const stage = first.getByRole("combobox", { name: "Stage", exact: true });
  await expect(stage.locator("option")).toHaveText([
    "No stage",
    "Tower of Adversity · Floor",
    "Whimpering Wastes · Floor",
    "Doubled Pawns Matrix · Floor",
  ]);
  await page.locator('[data-drag="Augusta"]').dragTo(first, { steps: 8 });
  await page.locator('[data-drag="Mortefi"]').dragTo(second, { steps: 8 });
  await stage.selectOption({ index: 1 });
  await second.getByLabel("Priority").selectOption("2");
  await expect(first.getByText("Augusta", { exact: true })).toBeVisible();
  await expect(second.getByText("Mortefi", { exact: true })).toBeVisible();
  await expect
    .poll(() => new URL(page.url()).searchParams.get("squads"))
    .toContain("2,1204");
  const shared = page.url();
  await page.goto(path);
  await page.getByLabel("Move Augusta to").press("s");
  await page.getByLabel("Move Mortefi to").press("s");
  await first.getByLabel("Move Mortefi to").press("s");
  await first.getByText("Stage and priority").press("Enter");
  await second.getByText("Stage and priority").press("Enter");
  await stage.press("t");
  await second.getByLabel("Priority").press("2");
  await expect(page).toHaveURL(shared);
  await page.goto(shared);
  await expect(first.getByLabel("Move Augusta to")).toBeVisible();
  await expect(second.getByLabel("Move Mortefi to")).toBeVisible();
  await second.getByText("Stage and priority").click();
  await expect(second.getByLabel("Priority")).toHaveValue("2");
  await first.getByText("Stage details").click();
  await expect(first).toContainText("Drake · Level unknown");
  await expect(first).toContainText("glacio 0%");
  await expect(first).toContainText("shown but not calculated");
  await expect(first).toContainText("Faster attacks");
});

test("future cycles leave planning available", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  await open(page, baseURL, path, false);
  await expect(page.getByText("No active cycle")).toBeVisible();
  await page.getByRole("button", { name: "Add third squad" }).click();
  await page.getByLabel("Move Verina to").selectOption("2");
  await expect(group(page, 3).getByLabel("Move Verina to")).toBeVisible();
  await expect(page.getByRole("region", { name: "Squad planner" })).toHaveCSS(
    "position",
    "static"
  );
});

test("the cycle ends while planning and keeps members", async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL);
  const first = group(page, 1);
  await page.getByLabel("Move Augusta to").press("s");
  await first.getByText("Stage and priority").click();
  await first.getByLabel("Stage").selectOption({ index: 3 });
  await expect(first.getByText("Stage details")).toBeVisible();
  await first.getByText("Stage details").click();
  await page.clock.fastForward(60_000);
  await expect(first.getByText("Floor: Faster attacks")).toBeVisible();
  await page.clock.fastForward(60_000);
  await expect(page.getByText("No active cycle")).toBeVisible();
  await expect(first.getByLabel("Stage")).toHaveValue("");
  await expect(first.getByLabel("Move Augusta to")).toBeVisible();
});

test("a broken link drops invalid entries and retains valid members only once", async ({
  page,
  baseURL,
}) => {
  await open(
    page,
    baseURL,
    `${path}?squads=99,1306,0,999999,oops@missing%7C2,1306,1204%7C%FF`
  );
  await expect(page.getByText("Ignored invalid")).toBeVisible();
  await group(page, 1).getByText("Stage and priority").click();
  await expect(group(page, 1).getByLabel("Priority")).toHaveValue("1");
  await expect(group(page, 1).getByLabel("Stage")).toHaveValue("");
  await expect(group(page, 1).getByLabel("Move Augusta to")).toBeVisible();
  await expect(group(page, 2).getByLabel("Move Mortefi to")).toBeVisible();
  await expect(page.getByLabel(moveLabel)).toHaveCount(3);
});

const touchTest = test.extend({
  hasTouch: true,
  viewport: { width: 375, height: 812 },
});
touchTest("drag an icon into a squad by touch", async ({ page, baseURL }) => {
  await open(page, baseURL);
  // Keep the drop target clear of the viewport's auto-scroll zone.
  await group(page, 1).evaluate((target) => {
    window.scrollBy(0, target.getBoundingClientRect().top - 160);
  });
  await expect(page.locator('[data-drag="Augusta"]')).toBeInViewport();
  const from = await page.locator('[data-drag="Augusta"]').boundingBox();
  const to = await group(page, 1).boundingBox();
  if (!(from && to)) {
    throw new Error("Missing drag target");
  }
  const session = await page.context().newCDPSession(page);
  const start = { x: from.x + 5, y: from.y + 5 };
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [start],
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ ...start, y: start.y - 20 }],
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: to.x + 30, y: to.y + to.height / 2 }],
  });
  await expect(group(page, 1)).toContainClass("outline-primary");
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(group(page, 1).getByLabel("Move Augusta to")).toBeVisible();
});

test("find and move a Resonator in a large roster", async ({
  page,
  baseURL,
}) => {
  const icons: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("assets.example/icons/")) {
      icons.push(request.url());
    }
  });
  const user = await open(page, baseURL, path, true, true);
  const search = page.getByRole("searchbox");
  await search.fill("test 2039");
  await expect(page.getByLabel(moveLabel)).toHaveCount(1);
  await expect(page.locator('[data-drag="Test 2039"] img')).toHaveCount(0);
  expect(icons).toEqual([]);
  await search.press("Tab");
  await expect(page.getByLabel("Move Test 2039 to")).toBeFocused();
  await page.keyboard.press("s");
  await expect(group(page, 1).getByLabel("Move Test 2039 to")).toBeFocused();
  await expect(page.getByText("No matching Resonators.")).toBeVisible();
  await user.mutation(api.account.applyImport, {
    reviewed: [],
    echoes: [],
    weapons: [],
    resonators: [{ resonatorId: 2039 }],
  });
  await page.getByRole("button", { name: "My account" }).click();
  await expect(page.locator('[data-drag="Test 2039"] img')).toHaveAttribute(
    "src",
    "https://assets.example/icons/test.svg"
  );
});

test("editing a link before stages load preserves the shared stage", async ({
  page,
  baseURL,
}) => {
  const stage = "tower_of_adversity/7/Floor";
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await open(page, baseURL, `${path}?squads=1@${stage}%7C1`, true, false, {
    ready,
    fail: false,
  });
  await expect(page.getByText("Loading stages…")).toBeVisible();
  await page.getByLabel("Move Augusta to").press("s");
  await expect
    .poll(() => new URL(page.url()).searchParams.get("squads"))
    .toBe(`1,1306@${stage}|1`);
  release();
  await group(page, 1).getByText("Stage and priority").click();
  await expect(group(page, 1).getByLabel("Stage")).toHaveValue(stage);
});

test("a failed cycle query keeps the stage on a priority edit", async ({
  page,
  baseURL,
}) => {
  const stage = "tower_of_adversity/7/Floor";
  await open(page, baseURL, `${path}?squads=1@${stage}%7C1`, true, false, {
    ready: Promise.resolve(),
    fail: true,
  });
  await expect(page.getByText("Could not load stages")).toBeVisible();
  await expect(page.getByText("No active cycle")).toHaveCount(0);
  await group(page, 1).getByText("Stage and priority").click();
  await group(page, 1).getByLabel("Priority").selectOption("2");
  await expect
    .poll(() => new URL(page.url()).searchParams.get("squads"))
    .toBe(`2@${stage}|1`);
});

test("a stage search excludes buffs and clears its result when the cycle ends", async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL, `${path}?squads=1,1306,1204,1503%7C1`);
  const first = group(page, 1);
  await first.getByText("Stage and priority").click();
  const stage = first.getByRole("combobox", { name: "Stage", exact: true });
  await stage.selectOption({ index: 2 });
  await expect(
    page.getByText("Squad 1 needs more enemy details.", { exact: false })
  ).toBeVisible();
  await stage.selectOption({ index: 1 });
  await page.getByRole("button", { name: "Find squad gear" }).click();
  await expect(
    page.getByText("Stage buffs are not calculated", { exact: false })
  ).toBeVisible();
  await expect(page.getByText("Proposed DPS")).toBeVisible();
  await page.clock.fastForward(120_000);
  await expect(page.getByText("No active cycle")).toBeVisible();
  await expect(page.getByText("Proposed DPS")).toHaveCount(0);
});
