import { createHash } from "node:crypto";
import { Effect } from "effect";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Patch } from "./cache";
import { readCache } from "./cache";
import { BundleWorker, loader } from "./load";

const body = JSON.stringify({ patch: "4.0.8" });
const hash = createHash("sha256").update(body).digest("hex");
type Version = Parameters<ReturnType<typeof loader>["update"]>[0];
const first: NonNullable<Version> = {
  version: "4.0.8-1",
  manifestUrl: undefined,
  manifestHash: undefined,
  gameDataHash: hash,
  gameDataUrl: "https://assets.example/game-data.json",
};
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
          return Promise.resolve({
            bytes,
            worker: { activate: vi.fn(), terminate: vi.fn() },
          });
        },
      })
    );
  return {
    changed,
    update: (version: Version) => run(data.update(version)),
    restore: () => run(data.restore),
    close: data.close,
  };
}

test("an invalid same-hash version does not relabel the cached or active patch", async () => {
  const browser = tab();
  fetchBundle.mockResolvedValueOnce(new Response(body));
  await browser.update(first);
  expect(browser.changed).toHaveBeenLastCalledWith({
    hash,
    version: first.version,
  });
  await browser.update({ ...first, version: "4.0.8-0" });
  expect(browser.changed).toHaveBeenLastCalledWith({
    hash,
    version: first.version,
  });
  browser.close();
  expect((await readCache()).map(({ patch }) => patch.version)).toEqual([
    first.version,
  ]);
  const reload = tab();
  await reload.restore();
  expect(reload.changed).toHaveBeenCalledWith({
    hash,
    version: first.version,
  });
  reload.close();
});
