import type { GameDataBundle } from "../../../../packages/shared-types/src/generated/GameDataBundle";

export interface Patch {
  hash: string;
  version: string;
}

interface Index {
  current?: Patch;
  previous?: Patch;
  wanted?: string;
}

// Issue all requests inside the transaction, including reads of the index shared by tabs.
function transaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, index: Index) => () => T
) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("wuwakit-game-data", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("bundles");
    open.onerror = () => reject(new Error("Cache unavailable"));
    open.onblocked = () => {
      open.onsuccess = () => open.result.close();
      reject(new Error("Cache blocked"));
    };
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("bundles", mode);
      db.close();
      const store = tx.objectStore("bundles");
      const index = store.get("index");
      tx.onabort = () => reject(tx.error);
      index.onsuccess = () => {
        const result = run(store, index.result ?? {});
        tx.oncomplete = () => resolve(result());
      };
    };
  });
}

export function readCache() {
  return transaction("readonly", (store, index) => {
    const requests = [index.current, index.previous].flatMap((patch) =>
      patch ? [{ patch, request: store.get(patch.hash) }] : []
    );
    return () =>
      requests.map(({ patch, request }) => ({
        patch,
        bytes: request.result as ArrayBuffer,
      }));
  });
}

// The latest wanted hash of any tab decides what a reload restores. After a
// rollback the wanted bundle is the stored previous one, so make it current.
export async function readBundle(patch: Patch): Promise<GameDataBundle> {
  const entries = await readCache();
  const bytes = entries.find((entry) => entry.patch.hash === patch.hash)?.bytes;
  if (!bytes) {
    throw new Error("Bundle unavailable");
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function want(patch: Patch) {
  return transaction("readwrite", (store, { current, previous }) => {
    const stored = previous?.hash === patch.hash;
    const known = stored || current?.hash === patch.hash;
    store.put(
      {
        // The same bytes can be published again under a new version.
        current: known ? patch : current,
        previous: stored ? current : previous,
        wanted: patch.hash,
      },
      "index"
    );
    return () => true;
  });
}

export function save(patch: Patch, bytes: ArrayBuffer) {
  return transaction("readwrite", (store, index) => {
    if (index.wanted !== patch.hash) {
      return () => false;
    }
    const previous =
      index.current?.hash === patch.hash ? index.previous : index.current;
    if (index.previous && index.previous.hash !== previous?.hash) {
      store.delete(index.previous.hash);
    }
    store.put(bytes, patch.hash);
    store.put({ current: patch, previous, wanted: patch.hash }, "index");
    return () => true;
  });
}
