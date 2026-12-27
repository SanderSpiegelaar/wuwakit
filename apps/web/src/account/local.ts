import { Effect } from "effect";
import type { WosDocument } from "../../../../packages/shared-types/src/generated/WosDocument";

const name = "wuwakit-account";

export function subscribe(refresh: () => void) {
  const channel = new BroadcastChannel(name);
  channel.onmessage = refresh;
  window.addEventListener("pageshow", refresh);
  return () => {
    channel.close();
    window.removeEventListener("pageshow", refresh);
  };
}

// Compare the exact reviewed JSON inside the write transaction, including for deletion.
function access(change?: { expected: string | undefined; next?: string }) {
  return new Promise<string | undefined>((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("account");
    open.onerror = () => reject(open.error);
    open.onblocked = () => {
      open.onsuccess = () => open.result.close();
      reject(new Error("Account storage blocked"));
    };
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("account")) {
        db.close();
        reject(new Error("Unreadable account store"));
        return;
      }
      const tx = db.transaction("account", change ? "readwrite" : "readonly");
      db.close();
      const store = tx.objectStore("account");
      const current = store.get("wos");
      tx.onabort = () => reject(tx.error);
      current.onsuccess = () => {
        const value: unknown = current.result;
        if (
          (value !== undefined && typeof value !== "string") ||
          (change && value !== change.expected)
        ) {
          tx.abort();
          return;
        }
        if (change) {
          if (change.next === undefined) {
            store.delete("wos");
          } else {
            store.put(change.next, "wos");
          }
        }
        tx.oncomplete = () => {
          if (change) {
            const channel = new BroadcastChannel(name);
            channel.postMessage(null);
            channel.close();
          }
          resolve(value);
        };
      };
    };
  });
}

export const readLocal = Effect.tryPromise(() => access());

export function saveLocalAccount(
  document: WosDocument,
  expected: string | undefined
) {
  return Effect.tryPromise(() =>
    access({ expected, next: JSON.stringify(document) })
  );
}

export function deleteLocalAccount(expected: string) {
  return Effect.tryPromise(() => access({ expected }));
}
