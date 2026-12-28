// Effect filesystem APIs are pinned to 4.2.2.
// @effect-diagnostics unstableApiUsage:off
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Effect, FileSystem } from "effect";

export interface Still {
  cost?: number;
  echo_name: string;
  level: number;
  main_stat?: { key: string; value: number };
  rarity?: number;
  substats?: { key: string; value: number }[];
}

export function readStills() {
  return Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = "fixtures/golden";
      const files = yield* fs.readDirectory(root, { recursive: true });
      return yield* Effect.forEach(
        files.filter((f) => f.endsWith(".expected.json")),
        (f) =>
          fs
            .readFileString(`${root}/${f}`)
            .pipe(Effect.map((body): Still => JSON.parse(body)))
      );
    }).pipe(Effect.provide(NodeFileSystem.layer))
  );
}
