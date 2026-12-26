// Effect filesystem APIs are pinned to 4.2.2.
// @effect-diagnostics unstableApiUsage:off
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Effect, FileSystem, Schema } from "effect";
import patch from "../patch.json";
import { normalizeEchoes } from "./echoes";
import { normalizeEquipmentEffects } from "./equipment";
import { tables } from "./tables";
import { decodeTable } from "./upstream";

const root = `scripts/ingest/.cache/${patch.arikatsu}`;
await Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const read = Effect.fnUntraced(function* <K extends keyof typeof tables>(
    name: K
  ) {
    return yield* decodeTable<(typeof tables)[K]["Type"]>(
      name,
      tables[name],
      yield* fs.readFileString(`${root}/BinData/${name}.json`)
    );
  });
  const textPath = "Textmaps/en/multi_text/MultiText.json";
  const english = yield* decodeTable(
    textPath,
    Schema.Struct({ Id: Schema.String, Content: Schema.String }),
    yield* fs.readFileString(`${root}/${textPath}`)
  );
  const rows = {
    "weapon/weaponconf": yield* read("weapon/weaponconf"),
    "phantom/phantomfettergroup": yield* read("phantom/phantomfettergroup"),
    "phantom/phantomfetter": yield* read("phantom/phantomfetter"),
    "phantom/phantomitem": yield* read("phantom/phantomitem"),
    "phantom/phantomskill": yield* read("phantom/phantomskill"),
  };
  const texts = new Map(english.map((r) => [r.Id, r.Content]));
  const { echoes } = yield* normalizeEchoes(
    {
      ...rows,
      "damage/damage": yield* read("damage/damage"),
      "phantom/phantomquality": yield* read("phantom/phantomquality"),
      "phantom/phantomlevel": yield* read("phantom/phantomlevel"),
      "phantom/phantomgrowth": yield* read("phantom/phantomgrowth"),
      "phantom/phantommainpropitem": yield* read("phantom/phantommainpropitem"),
      "phantom/phantommainproperty": yield* read("phantom/phantommainproperty"),
      "phantom/phantomrarity": yield* read("phantom/phantomrarity"),
    },
    texts
  );
  const catalog = yield* normalizeEquipmentEffects(echoes, rows, texts);
  for (const [kind, items] of Object.entries(catalog)) {
    const entries = [...items.values()];
    const effects = entries.flat();
    const unsupported = effects.filter(
      (e) => e.effect.kind === "unsupported"
    ).length;
    const empty = entries.filter((list) => list.length === 0).length;
    const partial = entries.filter((list) =>
      list.some((e) => e.effect.kind !== "unsupported")
    ).length;
    yield* Effect.logInfo(
      `${kind}: ${items.size} items, ${effects.length - unsupported} supported effects, ${unsupported} unsupported effects, ${items.size - partial - empty} unsupported-only items, ${empty} without effects`
    );
  }
}).pipe(Effect.provide(NodeFileSystem.layer), Effect.runPromise);
