import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  initSync,
  Session,
} from "../../../../crates/wuwa-wasm/pkg/wuwakit_wasm.js";
import fixture from "../../../../tests/golden/bundle/valid.json";
import type { Patch } from "./cache";
import { readCache } from "./cache";
import { BundleWorker, loader } from "./load";

initSync({
  module: readFileSync(
    new URL(
      "../../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
      import.meta.url
    )
  ),
});

function release(version: string, schema = fixture.requiredWosSchemaVersion) {
  const body = JSON.stringify(
    {
      ...fixture,
      patch: version.split("-")[0],
      requiredWosSchemaVersion: schema,
    },
    null,
    2
  );
  return {
    body,
    manifestUrl: undefined,
    manifestHash: undefined,
    version,
    gameDataHash: createHash("sha256").update(body).digest("hex"),
    gameDataUrl: `https://assets.example/${version}/game-data.json`,
  };
}
const first = release("4.0.8-1");
const next = release("4.0.9-1");
const fetchBundle = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("fetch", fetchBundle);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchBundle.mockReset();
});

function tab() {
  const changed = vi.fn<(patch: Patch | undefined) => void>();
  const data = loader(changed, "1 millis");
  const run = (effect: Effect.Effect<void, never, BundleWorker>) =>
    Effect.runPromise(
      Effect.provideService(effect, BundleWorker, {
        prepare(bytes) {
          const session = new Session(new TextDecoder().decode(bytes));
          return Promise.resolve({
            bytes,
            worker: { activate: vi.fn(), terminate: () => session.free() },
          });
        },
      })
    );
  return {
    changed,
    restore: () => run(data.restore),
    update: (version: typeof first | null) => run(data.update(version)),
    close: data.close,
  };
}

async function loaded() {
  const browser = tab();
  fetchBundle.mockResolvedValueOnce(new Response(first.body));
  await browser.update(first);
  return browser;
}

test("activates the verified bytes from the public URL and keeps only two releases", async () => {
  const browser = await loaded();
  expect(fetchBundle).toHaveBeenCalledWith(
    first.gameDataUrl,
    expect.anything()
  );
  expect(browser.changed).toHaveBeenCalledWith({
    hash: first.gameDataHash,
    version: first.version,
  });
  const third = release("4.0.10-1");
  fetchBundle.mockResolvedValueOnce(new Response(next.body));
  await browser.update(next);
  fetchBundle.mockResolvedValueOnce(new Response(third.body));
  await browser.update(third);
  expect((await readCache()).map(({ patch }) => patch.version)).toEqual([
    third.version,
    next.version,
  ]);
  browser.close();
});

test.each([
  ["wrong hash", next, () => Promise.resolve(new Response(`${next.body} `))],
  [
    "unsupported schema",
    release("4.0.9-1", 999),
    () => Promise.resolve(new Response(release("4.0.9-1", 999).body)),
  ],
  [
    "interrupted download",
    next,
    () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new Error("disconnected"));
            },
          })
        )
      ),
  ],
] as const)(
  "keeps the active session and stored patch after %s",
  async (_, version, response) => {
    const browser = await loaded();
    fetchBundle.mockImplementationOnce(response);
    await browser.update(version);
    expect(browser.changed).toHaveBeenCalledTimes(1);
    browser.close();
    const reload = tab();
    await reload.restore();
    expect(reload.changed).toHaveBeenCalledWith(
      expect.objectContaining({ version: first.version })
    );
    reload.close();
  }
);

test("tries again after a failed download", async () => {
  const browser = await loaded();
  fetchBundle
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(new Response(next.body));
  await browser.update(next);
  expect(browser.changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ version: next.version })
  );
  browser.close();
});

test("a failed query or another tab does not drop a running download", async () => {
  const browser = await loaded();
  const other = tab();
  await other.restore();
  let resolve!: (value: Response) => void;
  fetchBundle.mockReturnValueOnce(
    new Promise<Response>((done) => {
      resolve = done;
    })
  );
  const pending = browser.update(next);
  await vi.waitFor(() => expect(fetchBundle).toHaveBeenCalledTimes(2));
  await browser.update(null);
  await other.update(first);
  resolve(new Response(next.body));
  await pending;
  expect(browser.changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ version: next.version })
  );
  browser.close();
  other.close();
});

test("a rollback is what an offline reload restores", async () => {
  const stale = await loaded();
  const browser = tab();
  fetchBundle.mockResolvedValueOnce(new Response(next.body));
  await browser.update(next);
  await stale.update(first);
  await browser.update(first);
  expect(fetchBundle).toHaveBeenCalledTimes(2);
  expect(browser.changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ version: first.version })
  );
  expect((await readCache()).map(({ patch }) => patch.version)).toEqual([
    first.version,
    next.version,
  ]);
  stale.close();
  browser.close();
});

test("shows the new version when the same bytes are published again", async () => {
  const browser = await loaded();
  const again = { ...first, version: `${first.version.split("-")[0]}-2` };
  await browser.update(again);
  expect(fetchBundle).toHaveBeenCalledTimes(1);
  expect(browser.changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ version: again.version })
  );
  expect((await readCache())[0]?.patch.version).toBe(again.version);
  browser.close();
});

test("starts offline from the verified stored patch", async () => {
  (await loaded()).close();
  const browser = tab();
  await browser.restore();
  expect(fetchBundle).toHaveBeenCalledTimes(1);
  expect(browser.changed).toHaveBeenCalledWith({
    hash: first.gameDataHash,
    version: first.version,
  });
  browser.close();
});

test.each([true, false])(
  "drops a slow older download (same tab: %s)",
  async (same) => {
    const old = tab();
    const current = same ? old : tab();
    let resolve!: (value: Response) => void;
    const delayed = new Promise<Response>((done) => {
      resolve = done;
    });
    fetchBundle
      .mockReturnValueOnce(delayed)
      .mockResolvedValueOnce(new Response(next.body));
    const pending = old.update(first);
    await vi.waitFor(() => expect(fetchBundle).toHaveBeenCalledTimes(1));
    await current.update(next);
    resolve(new Response(first.body));
    await pending;
    expect(current.changed).toHaveBeenCalledTimes(1);
    expect(current.changed).toHaveBeenCalledWith(
      expect.objectContaining({ version: next.version })
    );
    expect((await readCache())[0]?.patch.version).toBe(next.version);
    current.close();
    if (!same) {
      old.close();
    }
  }
);

test("uses a verified patch in memory when storage is blocked", async () => {
  vi.stubGlobal("indexedDB", undefined);
  const browser = await loaded();
  expect(browser.changed).toHaveBeenCalledWith(
    expect.objectContaining({ version: first.version })
  );
  browser.close();
});

test("an aborted write leaves the last complete patch on disk", async () => {
  const browser = await loaded();
  const { put } = IDBObjectStore.prototype;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
    this: IDBObjectStore,
    value,
    key
  ) {
    const request = put.call(this, value, key);
    if (key === next.gameDataHash) {
      request.onsuccess = () => this.transaction.abort();
    }
    return request;
  });
  fetchBundle.mockResolvedValueOnce(new Response(next.body));
  await browser.update(next);
  expect(browser.changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ version: next.version })
  );
  browser.close();
  const reload = tab();
  await reload.restore();
  expect(reload.changed).toHaveBeenCalledWith(
    expect.objectContaining({ version: first.version })
  );
  reload.close();
});
