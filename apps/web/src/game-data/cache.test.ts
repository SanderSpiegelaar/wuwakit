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
  await save(earlier, bytes);
  expect((await readCache()).map(({ patch }) => patch)).toEqual([later]);
});

test("another tab that closed early does not stop a save", async () => {
  const mine: Patch = { hash: "same", version: "4.0.8-1" };
  const later: Patch = { hash: "same", version: "4.0.8-2" };
  await want(mine);
  await want(later);
  await save(mine, new ArrayBuffer(8));
  expect((await readCache()).map(({ patch }) => patch)).toEqual([later]);
});

test("a tab from before versions were stored does not stop a save", async () => {
  const patch: Patch = { hash: "same", version: "4.0.8-1" };
  await want(patch);
  await new Promise<void>((resolve) => {
    const open = indexedDB.open("wuwakit-game-data", 1);
    open.onsuccess = () => {
      const tx = open.result.transaction("bundles", "readwrite");
      tx.objectStore("bundles").put({ wanted: "same" }, "index");
      tx.oncomplete = () => {
        open.result.close();
        resolve();
      };
    };
  });
  await save(patch, new ArrayBuffer(8));
  expect((await readCache()).map((row) => row.patch)).toEqual([patch]);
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
