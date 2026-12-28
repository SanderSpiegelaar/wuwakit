import type { Page } from "@playwright/test";
import account from "../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};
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

async function open(page: Page, baseURL?: string, url = path, active = true) {
  const { user } = await setup(page.context(), baseURL);
  await publishBundle(
    user,
    page,
    "https://assets.example/squads.json",
    parity_bundle(),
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
          endsAt: time + 60_000,
          buffsJson: JSON.stringify(["Floor: Faster attacks"]),
          stagesJson: JSON.stringify({
            Floor: {
              enemyLevel: 90,
              otherEnemies: { Drake: { resistances: { glacio: 0 } } },
            },
          }),
        })
      )
    );
  });
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ body: "null", contentType: "application/json" })
  );
  await page.clock.install({ time });
  await page.goto(url);
  await page.getByLabel("Import fixture").setInputFiles({
    name: "account.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(account)),
  });
  await expect(page.getByLabel("Move Augusta to")).toBeVisible();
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
  const stage = first.getByLabel("Stage");
  await expect(stage.locator("option")).toHaveText([
    "No stage",
    "Tower of Adversity · Floor",
    "Whimpering Wastes · Floor",
    "Doubled Pawns Matrix · Floor",
  ]);
  await page.getByText("Augusta", { exact: true }).dragTo(first, { steps: 8 });
  await page.getByText("Mortefi", { exact: true }).dragTo(second, { steps: 8 });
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
  await stage.press("t");
  await second.getByLabel("Priority").press("2");
  await expect(page).toHaveURL(shared);
  await page.goto(shared);
  await expect(first.getByLabel("Move Augusta to")).toBeVisible();
  await expect(second.getByLabel("Move Mortefi to")).toBeVisible();
  await expect(second.getByLabel("Priority")).toHaveValue("2");
  await first.getByText("Stage details").click();
  await expect(first).toContainText("Drake · Level unknown");
  await expect(first).toContainText("glacio 0%");
  await expect(first).toContainText("shown but not calculated");
  await expect(first).toContainText("Faster attacks");
});

test("future cycles leave planning available", async ({ page, baseURL }) => {
  await open(page, baseURL, path, false);
  await expect(page.getByText("No active cycle")).toBeVisible();
  await page.getByRole("button", { name: "Add third squad" }).click();
  await page.getByLabel("Move Verina to").selectOption("2");
  await expect(group(page, 3).getByLabel("Move Verina to")).toBeVisible();
});

test("the cycle ends while planning and keeps members", async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL);
  const first = group(page, 1);
  await page.getByLabel("Move Augusta to").press("s");
  await first.getByLabel("Stage").selectOption({ index: 3 });
  await expect(first.getByText("Stage details")).toBeVisible();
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
touchTest("drag a name into a squad by touch", async ({ page, baseURL }) => {
  await open(page, baseURL);
  const from = await page.getByText("Augusta", { exact: true }).boundingBox();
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
  await expect(group(page, 1)).toHaveClass("outline");
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(group(page, 1).getByLabel("Move Augusta to")).toBeVisible();
});
