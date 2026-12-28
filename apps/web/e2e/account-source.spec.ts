import { readFile } from "node:fs/promises";
import type { BrowserContext, Page } from "@playwright/test";
import { api } from "../../../convex/_generated/api";
import requests from "../../../crates/wuwa-wasm/tests/parity/requests.json" with {
  type: "json",
};
import { publishBundle, setup } from "./account-backend";
import { expect, test } from "./fixtures";

const instanceId = "01111111-2222-4333-8444-555555555555";
const local = {
  schemaVersion: 1,
  patch: "4.0.0-1",
  echoes: [{ instanceId, echoId: 100 }],
  weapons: [],
  resonators: [],
};

async function signedOut(context: BrowserContext, baseURL?: string) {
  const { user, refreshAll, frames } = await setup(context, baseURL);
  const body = await readFile(
    new URL("../../../tests/golden/bundle/valid.json", import.meta.url)
  );
  const url = "https://assets.example/account.json";
  await publishBundle(user, context, url, body, local.patch);
  const session = "**/api/auth/get-session*";
  await context.route(session, (route) =>
    route.fulfill({ body: "null", contentType: "application/json" })
  );
  return { user, refreshAll, frames, login: () => context.unroute(session) };
}

function save(page: Page, document: unknown = local) {
  return page.getByLabel("Import fixture").setInputFiles({
    name: "account.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(document)),
  });
}

test("a signed-out import survives reload, names missing fields and stays private through sign-in", async ({
  context,
  page,
  baseURL,
}) => {
  const { login, user, refreshAll, frames } = await signedOut(context, baseURL);
  const uploads: string[] = [];
  context.on("request", (request) => {
    if (
      request.url().includes(instanceId) ||
      request.postData()?.includes(instanceId)
    ) {
      uploads.push(request.url());
    }
  });
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      if (payload.toString().includes(instanceId)) {
        uploads.push(socket.url());
      }
    })
  );
  await page.goto("/echoes");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  const known = {
    instanceId: "02222222-2222-4333-8444-555555555555",
    echoId: 6_000_121,
  };
  await save(page, { ...local, echoes: [...local.echoes, known] });
  const row = page.getByRole("row").filter({ hasText: "#100" });
  await expect(row).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  await expect(page.getByText("False Sovereign")).toBeVisible();
  await expect(row.getByRole("cell").nth(3)).toHaveText("Unknown");
  await page.getByText("Missing details", { exact: false }).click();
  await expect(page.getByText(`echo ${instanceId} · level`)).toBeVisible();
  await login();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "My account" })
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("No Echoes to show")).toBeVisible();
  await expect(row).toHaveCount(0);
  const control = "03333333-2222-4333-8444-555555555555";
  await page.evaluate(
    (id) =>
      new Promise<void>((resolve) => {
        const socket = new WebSocket("ws://127.0.0.1:3210/control");
        socket.onopen = () => {
          socket.send(JSON.stringify({ type: "Control", id }));
          socket.close();
          resolve();
        };
      }),
    control
  );
  await expect
    .poll(() => frames.some((frame) => frame.includes(control)))
    .toBe(true);
  expect([
    ...uploads,
    ...frames.filter((frame) => frame.includes(instanceId)),
  ]).toEqual([]);
  await user.mutation(api.account.applyImport, {
    reviewed: [],
    echoes: [{ instanceId, echoId: 101 }],
    weapons: [],
    resonators: [],
  });
  await refreshAll();
  await expect(page.getByText("#101")).toBeVisible();
  await page.getByRole("button", { name: "Imported on this device" }).click();
  await expect(row).toBeVisible();
  await expect(page.getByText("#101")).toHaveCount(0);
});

test("an incomplete Resonator names the missing Forte field without a score", async ({
  context,
  baseURL,
  page,
}) => {
  await signedOut(context, baseURL);
  await page.goto("/echoes");
  const account = { ...local, echoes: [], resonators: [{ resonatorId: 1306 }] };
  await save(page, account);
  await page.getByText("Missing details", { exact: false }).click();
  await expect(page.getByText("resonator 1306 · forte.normal")).toBeVisible();
  await page.getByLabel("Solver fixture").setInputFiles({
    name: "snapshot.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        account: JSON.stringify(account),
        request: requests.search,
        requested: [1306],
      })
    ),
  });
  const solution = page.getByTestId("solution");
  await expect(solution).toHaveText("SolverError: Solver failed");
});

test("synced edits refresh the snapshot and sign-out hides private rows", async ({
  context,
  baseURL,
  page,
}) => {
  const { login, user, refreshAll } = await signedOut(context, baseURL);
  await login();
  await user.mutation(api.account.applyImport, {
    ...localRecords(),
    reviewed: [],
  });
  await page.goto("/echoes");
  await page.getByText("Missing details", { exact: false }).click();
  const gap = page.getByText(`echo ${instanceId} · level`);
  await expect(gap).toBeVisible();
  await user.mutation(api.account.applyImport, {
    ...localRecords(5),
    reviewed: localRecords().echoes,
  });
  await refreshAll();
  await expect(page.getByText(`echo ${instanceId} · cost`)).toBeVisible();
  await expect(gap).toHaveCount(0);
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page.getByText("Signed in as Test Rover")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Signed out")).toBeVisible();
  await page.getByRole("link", { name: "Echoes", exact: true }).click();
  await expect(
    page.getByText("No account imported on this device.")
  ).toBeVisible();
  await expect(page.getByText("#100")).toHaveCount(0);
});

function localRecords(level?: number) {
  return {
    echoes: [{ instanceId, echoId: 100, level }],
    weapons: [],
    resonators: [],
  };
}

test("other tabs see complete writes and deletion requires confirmation", async ({
  context,
  baseURL,
  page,
}) => {
  await signedOut(context, baseURL);
  const other = await context.newPage();
  await page.goto("/echoes");
  await other.goto("/echoes");
  await expect(
    other.getByText("No account imported on this device.")
  ).toBeVisible();
  await save(page);
  await expect(other.getByText("#100")).toBeVisible();
  await save(other, { ...local, echoes: [{ instanceId, echoId: 102 }] });
  await expect(page.getByText("#102")).toBeVisible();
  const remove = page.getByRole("button", { name: "Delete import" });
  await remove.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("#102")).toBeVisible();
  await remove.click();
  await page.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(
    other.getByText("No account imported on this device.")
  ).toBeVisible();
});

for (const raw of ["{", JSON.stringify({ ...local, schemaVersion: 99 })]) {
  test(`preserves unsupported local data (${raw.length} bytes) against stale saves`, async ({
    context,
    baseURL,
    page,
  }) => {
    await signedOut(context, baseURL);
    await page.goto("/echoes");
    await expect(page.getByLabel("Import fixture")).toBeVisible();
    const stored = (value?: string) =>
      page.evaluate(
        (next) =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open("wuwakit-account");
            open.onsuccess = () => {
              const tx = open.result.transaction("account", "readwrite");
              open.result.close();
              const store = tx.objectStore("account");
              if (next) {
                store.put(next, "wos");
              }
              const read = store.get("wos");
              tx.oncomplete = () => resolve(read.result);
              tx.onabort = () => reject(tx.error);
            };
          }),
        value
      );
    await stored(raw);
    await save(page);
    await expect(page.getByText("Changed", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "unreadable or needs a newer version"
    );
    expect(await stored()).toBe(raw);
  });
}
