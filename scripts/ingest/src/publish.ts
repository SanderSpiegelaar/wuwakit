import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Data, Effect, Schema } from "effect";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import patch from "../patch.json";
import sources from "../sources.json";
import {
  bundleSources,
  checkRows,
  maxBundleBytes,
  validate,
} from "./bundle-check";

export class PublishError extends Data.TaggedError("PublishError")<{
  message: string;
  retry?: boolean;
}> {}

const fail = (message: string) => new PublishError({ message });
export const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export const versionPattern = /^(?=.{1,64}$)\d+\.\d+\.\d+-[1-9]\d*$/u;

const iconRecord = Schema.Struct({
  id: Schema.String,
  assets: Schema.Array(
    Schema.Struct({
      source: Schema.Literals(["alt3ri", "tools_assets"]),
      key: Schema.String,
    })
  ),
});
const iconKey = /^icons\/(?<hash>[a-f0-9]{64})\.(?:webp|png)$/u;
const reportSchema = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.String,
    sha256: Schema.String,
    bytes: Schema.Int,
    icons: Schema.Array(iconRecord),
  })
);

const kinds = {
  resonators: "resonator",
  weapons: "weapon",
  echoes: "echo",
  sonatas: "sonata",
  items: "item",
} as const satisfies Record<keyof GameDataBundle["entities"], string>;

export function entityRows(bundle: GameDataBundle, version: string) {
  return (Object.keys(kinds) as (keyof typeof kinds)[]).flatMap((key) =>
    bundle.entities[key].map((row) => ({
      version,
      kind: kinds[key],
      gameId: row.id,
      slug: row.entity.slug,
      payloadJson: JSON.stringify(row),
    }))
  );
}

export function batches(rows: ReturnType<typeof entityRows>) {
  const bodies: string[] = [];
  const prefix = '{"table":"gameEntities","rows":[';
  let group: string[] = [];
  const overhead = prefix.length + 2;
  let size = overhead;
  for (const row of rows) {
    const json = JSON.stringify(row);
    const bytes = Buffer.byteLength(json);
    if (bytes + overhead > 4 * 1024 * 1024) {
      throw fail("Entity exceeds batch limit");
    }
    if (
      group.length === 500 ||
      size + bytes + Number(group.length > 0) > 4 * 1024 * 1024
    ) {
      bodies.push(`${prefix}${group.join(",")}]}`);
      group = [];
      size = overhead;
    }
    size += bytes + Number(group.length > 0);
    group.push(json);
  }
  if (group.length) {
    bodies.push(`${prefix}${group.join(",")}]}`);
  }
  return bodies;
}

export function approved(bundle: GameDataBundle, prod: boolean) {
  const used = [
    "arikatsu",
    "wuthering_tools",
    "wuwalab",
    "kuro",
    ...bundleSources(bundle),
  ];
  return used.every((id) => {
    const credit = sources[id as keyof typeof sources];
    return (
      Object.hasOwn(sources, id) &&
      typeof credit === "string" &&
      credit.trim() &&
      (!prod ||
        (Array.isArray(sources.allowed) && sources.allowed.includes(id)))
    );
  });
}

export const checkedIcons = Effect.fnUntraced(function* (
  bundle: GameDataBundle,
  records: readonly (typeof iconRecord.Type)[],
  prod: boolean,
  dir: string
) {
  const owners = new Map<string, string[]>();
  for (const rows of Object.values(bundle.entities)) {
    for (const { entity } of rows) {
      owners.set(entity.slug, entity.assetKeys);
    }
  }
  for (const echo of bundle.entities.echoes) {
    for (const [i, p] of echo.phantoms.entries()) {
      owners.set(`${echo.entity.slug}/phantom-${i}`, p.assetKeys);
    }
  }
  const keys = new Map<string, string>();
  for (const { id, assets } of records) {
    const refs = owners.get(id);
    const listed = [...new Set(assets.map((a) => a.key))];
    if (
      !refs?.length ||
      refs.length !== listed.length ||
      refs.some((key, i) => key !== listed[i])
    ) {
      return yield* fail(`Missing or mismatched icon: ${id}`);
    }
    owners.delete(id);
    for (const { key, source } of assets) {
      const hash = iconKey.exec(key)?.groups?.hash;
      if (
        !(hash && sources[source]?.trim()) ||
        (prod && !sources.allowed.includes(source))
      ) {
        return yield* fail(`Invalid icon key or unapproved source: ${id}`);
      }
      keys.set(key, hash);
    }
  }
  if (owners.size) {
    return yield* fail("Incomplete icon report");
  }
  return yield* Effect.forEach(
    keys,
    ([key, hash]) =>
      Effect.tryPromise({
        try: async () => {
          const bytes = await readFile(`${dir}/${key}`);
          if (sha256(bytes) !== hash) {
            throw fail("Icon hash mismatch");
          }
          return { key, bytes, hash };
        },
        catch: () => fail(`Missing or corrupt icon: ${key}`),
      }),
    { concurrency: 6 }
  );
});

export const snapshot = Effect.fnUntraced(function* (
  version: string,
  prod: boolean
) {
  if (
    !versionPattern.test(version) ||
    version !== patch.version ||
    !version.startsWith(`${patch.resourceVersion}-`)
  ) {
    return yield* fail(
      "Expected the current resource version and publication number"
    );
  }
  const [bytes, reportBytes, checksum] = yield* Effect.tryPromise({
    try: () =>
      Promise.all(
        ["game-data.json", "report.json", "report.sha256"].map((name) =>
          readFile(`dist/${version}/${name}`)
        )
      ),
    catch: () => fail("Missing dist files. Run ingest:dry-run"),
  });
  if (bytes && bytes.length > maxBundleBytes) {
    return yield* fail("Bundle exceeds 64 MiB");
  }
  if (
    !(bytes && reportBytes && checksum) ||
    sha256(reportBytes) !== checksum.toString()
  ) {
    return yield* fail("Changed dry-run report");
  }
  const report = yield* Schema.decodeUnknownEffect(reportSchema)(
    reportBytes.toString()
  );
  if (
    report.version !== version ||
    report.bytes !== bytes.length ||
    report.sha256 !== sha256(bytes)
  ) {
    return yield* fail("Dist does not match dry-run report");
  }
  const json = bytes.toString();
  if (!bytes.equals(Buffer.from(json))) {
    return yield* fail("Invalid UTF-8");
  }
  yield* validate(json);
  const bundle = JSON.parse(json) as GameDataBundle;
  yield* checkRows(bundle, json);
  if (bundle.patch !== patch.patch || !approved(bundle, prod)) {
    return yield* fail("Unexpected patch or unapproved source");
  }
  const bodies = yield* Effect.try({
    try: () => batches(entityRows(bundle, version)),
    catch: () => fail("Invalid entity batch"),
  });
  const icons = yield* checkedIcons(
    bundle,
    report.icons,
    prod,
    `dist/${version}`
  );
  return { version, bytes, hash: report.sha256, bodies, icons };
});

export const poster =
  (convexSiteUrl: URL, secret: string) => (path: string, body: string) =>
    new Request(new URL(`api/ingest/${path}`, convexSiteUrl), {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
    });

export function contentType(key: string) {
  if (key.endsWith(".onnx")) {
    return "application/octet-stream";
  }
  if (key.endsWith(".webp")) {
    return "image/webp";
  }
  if (key.endsWith(".png")) {
    return "image/png";
  }
  return key.endsWith(".json") ? "application/json" : "text/plain";
}

export const storage =
  (sign: (key: string, method: "GET" | "PUT") => string) =>
  (key: string, body?: Buffer<ArrayBuffer>) => {
    const method = body ? "PUT" : "GET";
    const url = sign(key, method);
    return new Request(url, {
      method,
      body,
      headers: body
        ? {
            "If-None-Match": "*",
            "Content-Type": contentType(key),
          }
        : undefined,
    });
  };

interface Target {
  post: ReturnType<typeof poster>;
}

export const send = Effect.fnUntraced(
  function* (make: () => Request) {
    const request = yield* Effect.try({
      try: make,
      catch: () => fail("Invalid request"),
    });
    const response = yield* Effect.tryPromise({
      try: async () => {
        const result = await fetch(request, {
          redirect: "manual",
          signal: AbortSignal.timeout(60_000),
        });
        return {
          status: result.status,
          bytes:
            result.status === 200
              ? Buffer.from(await result.arrayBuffer())
              : Buffer.alloc(0),
          modified: result.headers.get("last-modified"),
        };
      },
      catch: () =>
        new PublishError({ message: "Network failure", retry: true }),
    });
    if (response.status >= 500) {
      return yield* new PublishError({
        message: `HTTP ${response.status}`,
        retry: true,
      });
    }
    if (
      response.status !== 200 &&
      !(request.method === "PUT" && response.status === 412)
    ) {
      return yield* fail(`HTTP ${response.status}`);
    }
    return response;
  },
  Effect.retry({
    times: 2,
    while: (error: PublishError) => error.retry === true,
  })
);

export const activate = (target: Target, version: string) =>
  send(() => target.post("activate", JSON.stringify({ version })));

export interface ScannerRelease {
  files: { key: string; bytes: Buffer<ArrayBuffer> }[];
  manifestHash: string;
}

export const publish = Effect.fnUntraced(function* (
  release: Effect.Success<ReturnType<typeof snapshot>>,
  target: Target & {
    publicUrl: URL;
    object: ReturnType<typeof storage>;
    dev: boolean;
  },
  scanner?: ScannerRelease
) {
  const { version, bytes, hash, bodies } = release;
  const key = `game-data/${version}/${hash}.json`;
  const gameDataUrl = new URL(key, target.publicUrl).href;
  const upload = Effect.fnUntraced(function* (
    path: string,
    data: Buffer<ArrayBuffer>,
    expected?: string
  ) {
    const matches = (received: Buffer) =>
      expected ? sha256(received) === expected : received.equals(data);
    yield* send(() => target.object(path, data));
    if (target.dev) {
      const stored = yield* send(() => target.object(path));
      if (!matches(stored.bytes)) {
        return yield* fail("Private bucket hash mismatch");
      }
    }
    const downloaded = yield* send(
      () => new Request(new URL(path, target.publicUrl))
    );
    if (!matches(downloaded.bytes)) {
      return yield* fail("Download hash mismatch");
    }
  });
  const marker = `versions/${version}.sha256`;
  if (scanner) {
    const current = yield* send(() => new Request(gameDataUrl));
    if (!current.bytes.equals(bytes)) {
      return yield* fail("Published bundle differs from scanner input");
    }
  } else {
    yield* Effect.forEach(
      release.icons,
      (icon) =>
        upload(`game-data/${version}/${icon.key}`, icon.bytes, icon.hash),
      { concurrency: 64, discard: true }
    );
    yield* upload(key, bytes, hash);
    yield* send(() => target.object(marker, Buffer.from(hash)));
  }
  const saved = yield* send(() => target.object(marker));
  const releasedAt = Date.parse(saved.modified ?? "");
  if (saved.bytes.toString() !== hash || !Number.isFinite(releasedAt)) {
    return yield* fail("Version already reserved or invalid release metadata");
  }
  if (scanner) {
    yield* Effect.forEach(
      scanner.files,
      (file) => upload(file.key, file.bytes),
      { discard: true }
    );
  }
  // Also with scanner files: an earlier publication may have stopped halfway.
  yield* Effect.forEach(
    bodies,
    (body) => send(() => target.post("batch", body)),
    { discard: true, concurrency: 1 }
  );
  const row = {
    version,
    gameDataHash: hash,
    gameDataUrl,
    releasedAt,
    ...(scanner && {
      manifestHash: scanner.manifestHash,
      manifestUrl: new URL(
        `game-data/${version}/scanner/${scanner.manifestHash}/scanner-manifest.json`,
        target.publicUrl
      ).href,
    }),
  };
  yield* send(() =>
    target.post("batch", JSON.stringify({ table: "gameVersions", rows: [row] }))
  );
  yield* activate(target, version);
});
