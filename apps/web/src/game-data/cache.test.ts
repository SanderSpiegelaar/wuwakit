import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Patch } from "./cache";
import { readCache, save, want } from "./cache";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test("a delayed save cannot replace a later wanted publication", async () => {
  const earlier: Patch = { hash: "same", version: "4.0.8-1" };
  const later: Patch = { hash: "same", version: "4.0.8-2" };
  const bytes = new ArrayBuffer(8);
  await want(earlier);
  await want(later);
  expect(await save(later, bytes)).toBe(true);
  expect(await save(earlier, bytes)).toBe(false);
  expect((await readCache()).map(({ patch }) => patch)).toEqual([later]);
});

test("rejects promptly when the database has no bundle store", async () => {
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("wuwakit-game-data", 1);
    open.onupgradeneeded = () => undefined;
    open.onsuccess = () => {
      open.result.close();
      resolve();
    };
    open.onerror = () => reject(open.error);
  });
  await expect(
    Promise.race([
      readCache(),
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error("readCache hung")), 250);
      }),
    ])
  ).rejects.toThrow("Cache unavailable");
});
