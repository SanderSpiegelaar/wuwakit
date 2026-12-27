import { strictEqual } from "node:assert/strict";
import { fileURLToPath } from "node:url";
import * as adapter from "@convex-dev/better-auth/adapter";
import type { BrowserContext, Page } from "@playwright/test";
import { convexTest } from "convex-test";
import { createServer } from "vite";
import { api } from "../../../convex/_generated/api";
import { accountRow } from "../../../convex/account";
import { requireUserId } from "../../../convex/auth";
import * as devices from "../../../convex/devices";
import schema from "../../../convex/schema";
import * as sync from "../../../convex/sync";
import { expect, signIn, test } from "./fixtures";

const tokenPattern = /^[a-f0-9]{64}$/u;

// Load the repo's import.meta.glob fixtures before entering Convex transactions.
// Vite's lazy imports use timers, which convex-test forbids inside mutations.
async function backend() {
  const vite = await createServer({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null },
    ssr: { noExternal: ["@convex-dev/better-auth"] },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { asUser } = (await vite.ssrLoadModule(
      "/convex/test.setup.ts"
    )) as typeof import("../../../convex/test.setup");
    const auth = await vite.ssrLoadModule("@convex-dev/better-auth/test");
    const generated = { "./_generated/api.js": async () => ({ api }) };
    const db = convexTest(schema, {
      ...generated,
      "./devices.ts": async () => devices,
      "./sync.ts": async () => sync,
    });
    db.registerComponent("betterAuth", auth.default.schema, {
      ...generated,
      "./adapter.ts": async () => adapter,
    });
    return await asUser(db, "rover");
  } finally {
    await vite.close();
  }
}

async function setup(context: BrowserContext, baseURL?: string) {
  await signIn(context, baseURL);
  const user = await backend();
  const iat = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({ iat, exp: iat + 3600 })
  ).toString("base64url");
  await context.route("**/api/auth/convex/token", (route) =>
    route.fulfill({ json: { token: `test.${payload}.test` } })
  );
  const subscribers = new Set<() => Promise<void>>();
  const answers: (boolean | undefined)[] = [];
  const gate = { opened: Promise.resolve() };
  // Bridge the browser's Convex socket to the real in-memory handlers.
  await context.routeWebSocket("ws://127.0.0.1:3210/**", (socket) => {
    let version = { querySet: 0, identity: 0, ts: "AAAAAAAAAAA=" };
    let queryId: number | undefined;
    function transition(modifications: unknown[], changes = {}) {
      const endVersion = { ...version, ...changes };
      socket.send(
        JSON.stringify({
          type: "Transition",
          startVersion: version,
          endVersion,
          modifications,
        })
      );
      version = endVersion;
    }
    async function refresh(changes = {}) {
      const value = await user.query(api.devices.pairingState);
      transition(
        queryId === undefined
          ? []
          : [
              {
                type: "QueryUpdated",
                queryId,
                value,
                logLines: [],
                journal: null,
              },
            ],
        changes
      );
    }
    socket.onClose(() => {
      subscribers.delete(refresh);
    });
    socket.onMessage(async (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.type === "Authenticate") {
        transition([], { identity: message.baseVersion + 1 });
      } else if (message.type === "ModifyQuerySet") {
        for (const change of message.modifications) {
          if (change.type === "Add") {
            strictEqual(change.udfPath, "devices:pairingState");
            ({ queryId } = change);
            subscribers.add(refresh);
          } else {
            queryId = undefined;
            subscribers.delete(refresh);
          }
        }
        await refresh({ querySet: message.newVersion });
      } else if (message.type === "Action" || message.type === "Mutation") {
        const {
          requestId,
          udfPath,
          args: [args],
        } = message;
        const pair = message.type === "Action";
        strictEqual(udfPath, pair ? "devices:pair" : "devices:revoke");
        if (pair) {
          answers.push(args.sameGameAccount);
          await gate.opened;
        }
        const result = pair
          ? await user.action(api.devices.pair, args)
          : await user.mutation(api.devices.revoke, args);
        socket.send(
          JSON.stringify({
            type: `${message.type}Response`,
            requestId,
            success: true,
            result,
            ts: version.ts,
            logLines: [],
          })
        );
        await Promise.all([...subscribers].map((update) => update()));
      }
    });
  });
  return { user, answers, gate };
}

async function start(page: Page, replace = false) {
  await page
    .getByRole("button", {
      name: replace ? "Replace desktop" : "Pair a desktop",
    })
    .click();
  const name = page.getByLabel("Device name");
  await name.fill("Laptop");
  await name.press("Enter");
}

test("pair once, forget the token and revoke across tabs", async ({
  context,
  page,
  baseURL,
}) => {
  const { gate } = await setup(context, baseURL);
  let resolve = () => {
    // Replaced below.
  };
  gate.opened = new Promise((done) => {
    resolve = done;
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/devices");
  await start(page);
  await expect(page.getByText("Creating token…")).toBeVisible();
  await page.keyboard.press("Escape");
  resolve();
  const code = page.locator("code");
  await expect(code).toBeVisible();
  const token = await code.innerText();
  expect(tokenPattern.test(token)).toBe(true);
  await page.getByRole("button", { name: "Copy token" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Token copied." })
  ).toBeVisible();
  expect(
    await page.evaluate(
      async (value) => (await navigator.clipboard.readText()) === value,
      token
    )
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375
  );
  await page.reload();
  await expect(page.getByText("Last use: Never used")).toBeVisible();
  expect(
    await page.evaluate(
      (value) =>
        [
          document.documentElement.outerHTML,
          JSON.stringify(localStorage),
          JSON.stringify(sessionStorage),
          location.href,
        ].some((text) => text.includes(value)),
      token
    )
  ).toBe(false);
  const other = await context.newPage();
  await other.goto("/devices");
  await expect(other.getByRole("heading", { name: "Laptop" })).toBeVisible();
  await page.getByRole("button", { name: "Revoke access" }).click();
  await expect(
    page.getByText("local data stays usable", { exact: false })
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Revoke access" }).click();
  await page.getByRole("button", { name: "Confirm revocation" }).click();
  await expect(other.getByText("No desktop paired.")).toBeVisible();
});

for (const same of [true, false]) {
  test(`cancel then replace for ${same ? "the same" : "another"} account`, async ({
    page,
    context,
    baseURL,
  }) => {
    const { user, answers } = await setup(context, baseURL);
    await user.action(api.devices.pair, { deviceName: "Office" });
    await user.run(async (ctx) => {
      await ctx.db.insert(
        "echoes",
        accountRow(await requireUserId(ctx), { instanceId: "1", echoId: 100 })
      );
    });
    const before = await user.query(api.devices.pairingState);
    await page.goto("/devices");
    await start(page, true);
    await page.getByRole("button", { name: "No, keep inventory" }).click();
    expect(answers).toEqual([]);
    expect(await user.query(api.devices.pairingState)).toEqual(before);
    await start(page, true);
    await page.getByRole("button", { name: "Yes, continue" }).click();
    await page
      .getByRole("button", {
        name: same ? "Yes, same account" : "No, different account",
      })
      .click();
    await expect(page.locator("code")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("code")).toHaveCount(0);
    expect(answers).toEqual([same]);
    expect(await user.query(api.devices.pairingState)).toMatchObject({
      device: { deviceName: "Laptop" },
      hasData: false,
    });
  });
}

test("new inventory during pairing still requires consent", async ({
  context,
  page,
  baseURL,
}) => {
  const { user, answers } = await setup(context, baseURL);
  await page.goto("/devices");
  await page.getByRole("button", { name: "Pair a desktop" }).click();
  await page.getByLabel("Device name").fill("Home");
  await user.run(async (ctx) => {
    await ctx.db.insert(
      "echoes",
      accountRow(await requireUserId(ctx), { instanceId: "1", echoId: 100 })
    );
  });
  await page.getByRole("button", { name: "Create token" }).click();
  await expect(
    page.getByRole("heading", { name: "Replace your stored inventory?" })
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(answers).toEqual([undefined]);
  expect(await user.query(api.devices.pairingState)).toEqual({
    device: null,
    hasData: true,
  });
});
