import type { FunctionReturnType } from "convex/server";
import type { Duration } from "effect";
import { Context, Effect, Schedule } from "effect";
import type { api } from "../../../../convex/_generated/api";
import type { Patch } from "./cache";
import { readCache, save, want } from "./cache";

type Version = FunctionReturnType<typeof api.gameData.activeVersion>;
const limit = 64 * 1024 * 1024;
const publication = /^\d+\.\d+\.\d+-[1-9]\d*$/u;
const validVersion = (version: string) =>
  version.length <= 64 && publication.test(version);

interface Candidate {
  bytes: ArrayBuffer;
  worker: Pick<Worker, "terminate"> & { activate: (patch: Patch) => void };
}

export class BundleWorker extends Context.Service<
  BundleWorker,
  {
    prepare: (bytes: ArrayBuffer) => Promise<Candidate>;
  }
>()("web/game-data/BundleWorker") {}

function download(url: string, signal: AbortSignal) {
  const source = new URL(url);
  const local =
    process.env.NODE_ENV !== "production" &&
    source.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(source.hostname);
  if (
    (!local && source.protocol !== "https:") ||
    source.username ||
    source.password
  ) {
    throw new Error("Invalid patch URL");
  }
  return fetchBundleBytes(url, signal);
}

export async function fetchBundleBytes(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    signal,
  });
  if (response.status !== 200 || !response.body) {
    throw new Error("Patch unavailable");
  }
  let size = 0;
  const bounded = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > limit) {
          throw new Error("Patch too large");
        }
        controller.enqueue(chunk);
      },
    })
  );
  return new Response(bounded).arrayBuffer();
}

const prepare = Effect.fn("gameData.prepare")(function* (
  patch: Patch,
  bytes: ArrayBuffer
) {
  const solver = yield* BundleWorker;
  return yield* Effect.tryPromise(async () => {
    if (!validVersion(patch.version) || bytes.byteLength > limit) {
      throw new Error("Invalid patch");
    }
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0")
    ).join("");
    if (hash !== patch.hash) {
      throw new Error("Patch SHA-256 mismatch");
    }
    return solver.prepare(bytes);
  });
});

export function loader(
  changed: (patch: Patch | undefined) => void,
  retryDelay: Duration.Input = "2 seconds"
) {
  let active: Patch | undefined;
  let worker: Candidate["worker"] | undefined;
  let generation = 0;

  function activate(patch: Patch, candidate: Candidate) {
    worker?.terminate();
    ({ worker } = candidate);
    worker.activate(patch);
    active = patch;
    changed(patch);
  }

  const restore = Effect.gen(function* () {
    const cached = yield* Effect.tryPromise(readCache).pipe(
      Effect.orElseSucceed(() => [])
    );
    for (const { patch, bytes } of cached) {
      const candidate = yield* prepare(patch, bytes).pipe(
        Effect.orElseSucceed(() => undefined)
      );
      if (candidate) {
        if (generation === 0) {
          activate(patch, candidate);
        } else {
          candidate.worker.terminate();
        }
        return;
      }
    }
    if (generation === 0) {
      changed(undefined);
    }
  });

  const resolve = Effect.fn("gameData.resolve")(function* (
    id: number,
    patch: Patch,
    url: string
  ) {
    const storage = yield* Effect.tryPromise(() => want(patch)).pipe(
      Effect.orElseSucceed(() => false)
    );
    if (id !== generation) {
      return;
    }
    if (active?.hash === patch.hash) {
      if (active.version !== patch.version) {
        worker?.activate(patch);
        active = patch;
        changed(patch);
      }
      return;
    }
    // A rollback works offline when the previous bundle is still stored.
    let candidate = yield* Effect.tryPromise(readCache).pipe(
      Effect.map((rows) => rows.find((row) => row.patch.hash === patch.hash)),
      Effect.flatMap((row) =>
        row ? prepare(patch, row.bytes) : Effect.undefined
      ),
      Effect.orElseSucceed(() => undefined)
    );
    candidate ??= yield* Effect.tryPromise((signal) => {
      if (id !== generation) {
        throw new Error("Superseded");
      }
      return download(url, signal);
    }).pipe(
      Effect.flatMap((bytes) => prepare(patch, bytes)),
      Effect.tapError(() =>
        Effect.sync(() => {
          if (id === generation && !active) {
            changed(undefined);
          }
        })
      ),
      // Nothing else asks again while the tab stays open. Waits 2 s to about 4 min.
      Effect.retry({
        schedule: Schedule.exponential(retryDelay),
        times: 7,
        while: () => id === generation,
      }),
      Effect.orElseSucceed(() => undefined)
    );
    if (!candidate) {
      return;
    }
    if (storage && id === generation) {
      // Another tab may want a different bundle on disk. This tab still uses its own.
      yield* Effect.tryPromise(() => save(patch, candidate.bytes)).pipe(
        Effect.ignore
      );
    }
    if (id === generation) {
      activate(patch, candidate);
    } else {
      candidate.worker.terminate();
    }
  });

  const update = Effect.fn("gameData.update")(function* (version: Version) {
    if (!version) {
      // The query failed or nothing is published. Let a running download finish.
      if (!active) {
        changed(undefined);
      }
      return;
    }
    generation += 1;
    const id = generation;
    const patch = {
      version: version.version,
      hash: version.gameDataHash.toLowerCase(),
    };
    if (!validVersion(patch.version)) {
      if (!active) {
        changed(undefined);
      }
      return;
    }
    yield* resolve(id, patch, version.gameDataUrl);
  });

  return {
    restore,
    update,
    close() {
      generation += 1;
      worker?.terminate();
    },
  };
}
