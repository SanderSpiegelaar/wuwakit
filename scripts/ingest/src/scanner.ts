import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { Effect, Schema } from "effect";
import patch from "../patch.json";
import { PublishError, snapshot } from "./publish";

const digest = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u));
const output = Schema.fromJsonString(
  Schema.Struct({
    manifest: Schema.String,
    templates: Schema.String,
    hash: digest,
  })
);
const references = Schema.fromJsonString(
  Schema.Struct({
    hashAlgorithm: Schema.Struct({
      name: Schema.Literal("dct"),
      version: Schema.Literal(1),
    }),
    templateBundle: Schema.Struct({ sha256: digest }),
    models: Schema.Tuple([Schema.Struct({ sha256: digest })]),
  })
);

export const scannerFiles = Effect.fnUntraced(function* (
  version: string,
  publicUrl: URL,
  build: boolean
) {
  const dir = `dist/${version}`;
  const prefix = `game-data/${version}/scanner/`;
  const [model, license] = yield* Effect.tryPromise({
    try: () =>
      Promise.all([
        readFile(`${dir}/inference.onnx`),
        readFile("scripts/ingest/Apache-2.0.txt"),
      ]),
    catch: () => new PublishError({ message: "Missing OCR model or licence" }),
  });
  const result = yield* Effect.try({
    try: () =>
      execFileSync(
        "cargo",
        [
          "run",
          "--quiet",
          "--release",
          "-p",
          "wuwakit-vision",
          "--bin",
          "icon-hash",
          "--",
          "--scanner",
          dir,
          new URL(prefix, publicUrl).href,
        ],
        {
          input: model,
          encoding: "utf8",
          stdio: "pipe",
          maxBuffer: 16 * 1024 * 1024,
        }
      ),
    catch: (error) => new PublishError({ message: String(error) }),
  });
  const { manifest, templates, hash } =
    yield* Schema.decodeUnknownEffect(output)(result);
  const { templateBundle, models } =
    yield* Schema.decodeUnknownEffect(references)(manifest);
  const modelHash = models[0].sha256;
  // Template bitsets are u64. Never round-trip their JSON through JS numbers.
  const files = [
    { name: "LICENSE.txt", hash: modelHash, bytes: license },
    { name: "inference.onnx", hash: modelHash, bytes: model },
    {
      name: "panel-hashes.json",
      hash: templateBundle.sha256,
      bytes: Buffer.from(templates),
    },
    { name: "scanner-manifest.json", hash, bytes: Buffer.from(manifest) },
  ];
  yield* Effect.forEach(
    files,
    (file) =>
      Effect.tryPromise({
        try: async () => {
          const path = `${dir}/${file.name}`;
          if (build && file.name !== "inference.onnx") {
            await writeFile(path, file.bytes);
          } else if (!(await readFile(path)).equals(file.bytes)) {
            throw new Error("changed");
          }
        },
        catch: () =>
          new PublishError({
            message: `Missing or changed ${file.name}. Rebuild scanner files`,
          }),
      }),
    { discard: true }
  );
  return {
    manifestHash: hash,
    files: files.map((file) => ({
      key: `${prefix}${file.hash}/${file.name}`,
      bytes: file.bytes,
    })),
  };
});

if (import.meta.main) {
  const publicUrl = new URL(process.argv[2] ?? "http://127.0.0.1:8787/");
  const scanner = await Effect.runPromise(
    Effect.gen(function* () {
      yield* snapshot(patch.version, false);
      return yield* scannerFiles(patch.version, publicUrl, true);
    })
  );
  await writeFile(
    `dist/${patch.version}/scanner-keys.txt`,
    scanner.files.map((file) => file.key).join("\n")
  );
  for (const file of scanner.files) {
    console.log(file.key, file.bytes.length);
  }
}
