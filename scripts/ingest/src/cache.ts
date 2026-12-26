// @effect-diagnostics unstableApiUsage:off
import { Effect, FileSystem, Schema } from "effect";
import patch from "../patch.json";
import { tables } from "./tables";
import { decodeTable } from "./upstream";

export const cache = "scripts/ingest/.cache";
export const loadTables = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  function read<T>(path: string, schema: Schema.ConstraintDecoder<T>) {
    return fs
      .readFileString(`${cache}/${patch.arikatsu}/${path}.json`)
      .pipe(Effect.flatMap((body) => decodeTable(path, schema, body)));
  }
  const english = yield* read(
    "Textmaps/en/multi_text/MultiText",
    Schema.Struct({ Id: Schema.String, Content: Schema.String })
  );
  const texts = new Map(english.map((r) => [r.Id, r.Content]));
  const decoded = yield* Effect.forEach(
    Object.entries(tables),
    ([name, schema]) =>
      read<unknown>(`BinData/${name}`, schema).pipe(
        Effect.map((data) => [name, data] as const)
      )
  );
  const rows = Object.fromEntries(decoded) as {
    [K in keyof typeof tables]: (typeof tables)[K]["Type"][];
  };
  return { rows, texts };
});
