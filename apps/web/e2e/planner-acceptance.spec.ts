import { ok } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { download } from "./support/export-json";
import { watchKey } from "./support/key-leak";
import { activateCycle, connect } from "./support/planner-account";
import { completion, stream } from "./support/planner-stream";

const a = new URL("https://a.example/v1");
const b = new URL("https://b.example/v1");
const keyA = "synthetic+planner/A=";
const keyB = "synthetic+planner/B=";
const cleanup = "topUnrolledEchoCandidates[1].fullTuning.upgradeProbability";
const fileLabel = /^Choose (?:a|another) file$/u;

async function configure(page: Page, url: URL, key: string) {
  await page.goto("/provider");
  await page.getByRole("combobox", { name: "Provider" }).selectOption("Custom");
  await page.getByLabel("Base URL").fill(url.href);
  const password = page.getByLabel("API key");
  await expect(password).toHaveValue("");
  await page.getByLabel("Model").fill("mock");
  await password.fill(key);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved on this device.")).toBeVisible();
  await page.goto("/app/planner");
}

async function dashboard(page: Page) {
  await page.goto("/echoes");
  await expect(page.getByRole("table")).toHaveAttribute("aria-rowcount", "7");
  await page.goto("/builds");
  await page.getByRole("combobox", { name: "Resonator" }).selectOption("1306");
  await expect(
    page.getByText("Scenario · augusta", { exact: false })
  ).toBeVisible();
  await page.goto("/app/squads?squads=1%7C2%2C1503%2C1306%2C1204");
  await page.getByRole("button", { name: "Find squad gear" }).click();
  await expect(page.getByText("Proposed DPS")).toBeVisible();
  await page.goto("/app/farming");
  await expect(page.getByRole("heading", { name: "Day by day" })).toBeVisible();
  await page.goto("/app/convene");
  await page.getByRole("main").getByText("Pull history").click();
  await expect(page.getByText("Baizhi", { exact: true })).toBeVisible();
  await page.goto("/app/import");
  await expect(page.getByLabel(fileLabel)).toBeVisible();
}

async function roundTrip(page: Page, id: string) {
  await page.getByText("Export JSON", { exact: true }).click();
  const json = await download(page);
  expect(JSON.parse(json).echoes).toContainEqual(
    expect.objectContaining({ instanceId: id, locked: false })
  );
  await page.getByLabel(fileLabel).setInputFiles({
    name: "account.json",
    mimeType: "application/json",
    buffer: Buffer.from(json),
  });
  await page.getByRole("button", { name: "Review gear" }).click();
  await page.getByRole("button", { name: "Save in this browser" }).click();
  await expect(page.getByText("Saved in this browser.")).toBeVisible();
  await page.reload();
  await page.getByText("Export JSON", { exact: true }).click();
  await page.getByRole("button", { name: "Imported on this device" }).click();
  expect(JSON.parse(await download(page))).toEqual(JSON.parse(json));
  return json;
}

test("signed-in planner keeps each key at its provider through sync, export, import and sign-out", async ({
  page,
}) => {
  const logs = process.env.PLANNER_LOG_DIR;
  ok(logs);
  const checkA = await watchKey(page, keyA, [a]);
  const checkB = await watchKey(page, keyB, [b]);
  const calls: string[] = [];
  const prompts: string[] = [];
  let reply = stream("budget.schedule[1].waveplates");
  await page.route("https://*.example/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const key = url.origin === a.origin ? keyA : keyB;
    expect(req.headers().authorization).toBe(`Bearer ${key}`);
    expect(req.postData()).not.toContain(key);
    calls.push(url.origin);
    prompts.push(req.postDataJSON().messages.at(-1).content);
    if (!reply) {
      await route.abort("connectionrefused");
      return;
    }
    await route.fulfill({ contentType: "text/event-stream", body: reply });
  });
  const inventory = await connect(page);
  const start = page.getByRole("button", { name: "Start", exact: true });
  const advice = page.getByRole("region", { name: "Provider advice" });
  async function ask(text: string) {
    await page.getByText("Preview account data").click();
    const preview = await page.locator("pre").innerText();
    await page.getByText("Preview account data").click();
    await start.click();
    await expect(advice).toContainText(text);
    expect(prompts.at(-1)).toBe(preview);
  }
  await page.goto("/app/planner");
  await expect(page.getByLabel("Endgame advice")).toBeDisabled();
  await expect(
    page.getByText("Unavailable. No active endgame cycle is loaded.")
  ).toBeVisible();
  await expect(
    page.getByText(
      "Add levels, Forte details and an equipped weapon for Augusta."
    )
  ).toBeVisible();
  await expect(start).toBeDisabled();
  await inventory.complete();
  await expect(page.getByText("80 Waveplates", { exact: true })).toBeVisible();
  await expect(start).toBeDisabled();
  await dashboard(page);
  await configure(page, a, keyA);
  await ask("80 Waveplates");
  await expect(advice).toContainText(
    "Section hidden because its claims could not be verified."
  );
  await expect(advice).not.toContainText("87%");
  await configure(page, b, keyB);
  reply = stream(cleanup);
  await page.getByLabel("Echo bag cleanup").check();
  await ask("Verina (estimated 10.9% upgrade probability)");
  await inventory.unlock();
  await expect(
    page.getByText("Outdated advice hidden", { exact: false })
  ).toBeVisible();
  await page.getByLabel("Pull advice", { exact: true }).check();
  await page.getByRole("checkbox", { name: "Verina" }).check();
  reply = completion(
    JSON.stringify({
      elements: [
        {
          target: "roster.targetIds[0]",
          pool: "conveneState[0]",
          action: "wait",
        },
      ],
    })
  );
  await ask("Wait for a confirmed banner for Verina");
  await activateCycle(page);
  await page.getByLabel("Endgame advice").check();
  reply = completion(
    JSON.stringify({
      elements: [
        {
          cycle: "activeEndgame.towerOfAdversity",
          subject: "squadDiagnostics[0]",
          focus: "builds[0]",
        },
      ],
    })
  );
  await ask("Conflict-free squad gear");
  reply = stream(cleanup, true);
  await page.getByLabel("Echo bag cleanup").check();
  await start.click();
  await expect(
    page.getByText("The answer was interrupted.", { exact: false })
  ).toBeVisible();
  reply = "";
  await start.click();
  await expect(
    page.getByText("Could not connect.", { exact: false })
  ).toBeVisible();
  await dashboard(page);
  const json = await roundTrip(page, inventory.id);
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Signed out")).toBeVisible();
  await page.goto("/devices");
  await expect(page.getByText("Sign in to view your account.")).toBeVisible();
  expect(calls).toEqual([
    a.origin,
    b.origin,
    b.origin,
    b.origin,
    b.origin,
    b.origin,
  ]);
  const functions = () => readFile(join(logs, "functions.log"), "utf8");
  // Wait for a new function log after sign-out, including on repeated runs.
  const marker = "/api/manifest/latest";
  const before = (await functions()).length;
  const manifest = await page.request.get(`http://127.0.0.1:13322${marker}`);
  expect(manifest.status()).toBe(200);
  await expect
    .poll(async () => (await functions()).slice(before).includes(marker))
    .toBe(true);
  const extra = {
    functions: await functions(),
    export: json,
    Next: await readFile(join(logs, "next.log"), "utf8"),
    Convex: await readFile(join(logs, "convex.log"), "utf8"),
  };
  expect(extra.Next.length).toBeGreaterThan(0);
  expect(extra.Convex.length).toBeGreaterThan(0);
  await checkA(extra);
  await checkB(extra);
});
