import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { validate } from "convex-helpers/validators";
import { Effect } from "effect";
import { assert, expect, test, vi } from "vitest";
import { activation, batch, wellFormed } from "../../../convex/ingest";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import golden from "../../../tests/golden/bundle/valid.json";
import patch from "../patch.json";
import entities from "../samples/gameEntities.json";
import versions from "../samples/gameVersions.json";
import sources from "../sources.json";
import {
  activate,
  approved,
  batches,
  checkedIcons,
  entityRows,
  poster,
  publish,
  sha256,
  snapshot,
  storage,
  versionPattern,
} from "./publish";

import { scannerFiles } from "./scanner";

const bundle = golden as unknown as GameDataBundle;
const [sample] = entities;
const [metadata] = versions;
if (!(sample && metadata)) {
  throw new Error("Missing ingest samples");
}
const { version } = sample;
const { releasedAt } = metadata;
const bytes = Buffer.from(JSON.stringify(bundle));
const hash = sha256(bytes);
const rows = entityRows(bundle, version);
const release = { icons: [], bytes, hash, version, bodies: batches(rows) };
const [item] = bundle.entities.items;
if (!item) {
  throw new Error("Missing sample");
}
const itemSlug = item.entity.slug;
const iconKey = `icons/${hash}.webp`;
const sampleBundle = {
  ...bundle,
  entities: {
    items: [{ ...item, entity: { ...item.entity, assetKeys: [iconKey] } }],
    resonators: [],
    weapons: [],
    echoes: [],
    sonatas: [],
  },
};

test("committed entity sample round trips and an unsettled source blocks prod", () => {
  const resonators = [JSON.parse(sample.payloadJson)];
  expect(
    entityRows(
      { ...bundle, entities: { ...bundle.entities, resonators } },
      version
    )[0]
  ).toEqual(sample);
  expect(approved(bundle, false)).toBe(true);
  expect(approved(bundle, true)).toBe(true);
  const [activity] = bundle.yields;
  assert(activity);
  const drops = [{ itemId: 7, expectedQuantityPerRun: 1, source: "encore" }];
  const unsettled = { ...bundle, yields: [{ ...activity, drops }] };
  expect(approved(unsettled, false)).toBe(true);
  expect(approved(unsettled, true)).toBe(false);
});

test("rejects version strings longer than 64 characters", () => {
  const limit = `4.0.8-1${"0".repeat(57)}`;
  expect(limit).toHaveLength(64);
  expect(versionPattern.test(limit)).toBe(true);
  expect(versionPattern.test(`${limit}0`)).toBe(false);
});

test("counts UTF-8 bytes including escaped payloads and the envelope", () => {
  const [row] = rows;
  if (!row) {
    throw new Error("Missing fixture");
  }
  expect(
    batches(new Array(501).fill(row)).map((b) => JSON.parse(b).rows.length)
  ).toEqual([500, 1]);
  const large = { ...row, payloadJson: JSON.stringify('漢"'.repeat(430_000)) };
  const bodies = batches([large, large]);
  expect(bodies).toHaveLength(2);
  expect(bodies.every((b) => Buffer.byteLength(b) <= 4_194_304)).toBe(true);
  expect(() =>
    batches([{ ...large, payloadJson: large.payloadJson.repeat(2) }])
  ).toThrow();
});

async function mock(fault: string) {
  const objects = new Map<string, Buffer>();
  const writes: string[] = [];
  const state = {
    active: "4.0.7-1",
    attempts: 0,
    entityRows: [] as unknown[],
    versions: [] as unknown[],
  };
  const server = createServer(async (req, res) => {
    const path = req.url ?? "";
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    if (req.method === "PUT") {
      if (req.headers["if-none-match"] !== "*") {
        res.writeHead(400).end();
      } else if (fault === "upload") {
        state.attempts += 1;
        res.writeHead(503).end();
      } else if (objects.has(path)) {
        res.writeHead(412).end();
      } else {
        objects.set(path, body);
        res.end();
      }
      return;
    }
    if (req.method === "GET") {
      res.setHeader("Last-Modified", new Date(releasedAt).toUTCString());
      const stored = path.startsWith("/private/")
        ? objects.get(path)
        : objects.get(`/private${path}`);
      res.end(
        fault === "hash" && path.startsWith("/game-data/") ? "wrong" : stored
      );
      return;
    }
    if (req.headers.authorization !== "Bearer mock") {
      res.writeHead(401).end();
      return;
    }
    const data: unknown = JSON.parse(body.toString());
    if (
      path === "/api/ingest/batch" &&
      validate(batch, data) &&
      wellFormed(data)
    ) {
      writes.push(data.table);
      if (fault === "batch") {
        res.writeHead(400).end();
        return;
      }
      if (data.table === "gameVersions") {
        state.versions = data.rows;
      } else {
        state.entityRows = data.rows;
        if (fault === "lost" || (fault === "once" && state.attempts === 0)) {
          state.attempts += 1;
          req.socket.destroy();
          return;
        }
      }
      res.end();
      return;
    }
    if (path === "/api/ingest/activate" && validate(activation, data)) {
      writes.push("activate");
      if (fault === "activation") {
        res.writeHead(404).end();
        return;
      }
      state.active = data.version;
      res.end();
      return;
    }
    res.writeHead(400).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Missing port");
  }
  const publicUrl = new URL(`http://127.0.0.1:${addr.port}/`);
  const target = {
    dev: true,
    publicUrl,
    post: poster(publicUrl, "mock"),
    object: storage((key) => new URL(`private/${key}`, publicUrl).href),
  };
  return {
    objects,
    writes,
    state,
    target,
    run: () => Effect.runPromise(publish(release, target)),
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

test("an exact-limit first row does not emit an empty batch", () => {
  const [row] = rows;
  if (!row) {
    throw new Error("Missing fixture");
  }
  const limit = 4 * 1024 * 1024;
  const overhead = Buffer.byteLength('{"table":"gameEntities","rows":[]}');
  const base = Buffer.byteLength(JSON.stringify({ ...row, payloadJson: "" }));
  const exact = {
    ...row,
    payloadJson: "a".repeat(limit - overhead - base),
  };
  expect(Buffer.byteLength(JSON.stringify(exact)) + overhead).toBe(limit);
  const bodies = batches([exact]);
  expect(bodies).toHaveLength(1);
  expect(Buffer.byteLength(bodies[0] ?? "")).toBe(limit);
});

test("an absent icon credit prevents all writes, even for an existing report", async () => {
  const server = await mock("success");
  const original = sources.alt3ri;
  try {
    Reflect.deleteProperty(sources, "alt3ri");
    const run = Effect.gen(function* () {
      const icons = yield* checkedIcons(
        sampleBundle,
        [
          {
            id: itemSlug,
            assets: [{ key: iconKey, source: "alt3ri" }],
          },
        ],
        false,
        "dist"
      );
      yield* publish({ ...release, icons }, server.target);
    });
    await expect(Effect.runPromise(run)).rejects.toThrow("unapproved");
    expect(server.objects.size).toBe(0);
    expect(server.writes).toEqual([]);
  } finally {
    sources.alt3ri = original;
    server.close();
  }
});

test("uploads the icon once and verifies both copies before activation", async () => {
  const server = await mock("success");
  const data = Buffer.from("mock image");
  const digest = sha256(data);
  const key = `icons/${digest}.webp`;
  const path = `/private/game-data/${version}/${key}`;
  const run = () =>
    Effect.runPromise(
      publish(
        { ...release, icons: [{ key, bytes: data, hash: digest }] },
        server.target
      )
    );
  try {
    await run();
    expect(server.objects.get(path)).toEqual(data);
    server.objects.set(path, Buffer.from("corrupt"));
    await expect(run()).rejects.toThrow("Private bucket hash mismatch");
    expect(server.writes).toEqual(order);
  } finally {
    server.close();
  }
});

const order = ["gameEntities", "gameVersions", "activate"];
test.each([
  ["upload", 3, []],
  ["hash", 0, []],
  ["batch", 0, ["gameEntities"]],
  ["activation", 0, order],
  ["lost", 3, new Array(3).fill("gameEntities")],
] as const)(
  "failed %s preserves the active version",
  async (fault, attempts, writes) => {
    const server = await mock(fault);
    try {
      await expect(server.run()).rejects.toThrow();
      expect(server.state.active).toBe("4.0.7-1");
      expect(server.state.attempts).toBe(attempts);
      expect(server.writes).toEqual(writes);
    } finally {
      server.close();
    }
  }
);

test("replay preserves bytes and release time, rollback only activates", async () => {
  const server = await mock("success");
  const { state, target, writes, objects } = server;
  try {
    await server.run();
    await server.run();
    expect(objects.size).toBe(2);
    expect(objects.get(`/private/game-data/${version}/${hash}.json`)).toEqual(
      bytes
    );
    expect(state.active).toBe(version);
    expect(state.entityRows).toEqual(rows);
    expect(state.versions).toEqual([
      {
        version,
        gameDataHash: hash,
        gameDataUrl: `${target.publicUrl.href}game-data/${version}/${hash}.json`,
        releasedAt,
      },
    ]);
    expect(writes).toEqual([...order, ...order]);
    await Effect.runPromise(activate(target, "4.0.7-1"));
    expect(state.active).toBe("4.0.7-1");
    objects.set(`/private/versions/${version}.sha256`, Buffer.from("other"));
    await expect(server.run()).rejects.toThrow("reserved");
    expect(writes).toEqual([...order, ...order, "activate"]);
  } finally {
    server.close();
  }
});

const read = vi.hoisted(() => vi.fn());
vi.mock("node:fs/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs/promises")>()),
  readFile: read,
}));

test("rejects missing dist, edited report and changed bytes of the same size", async () => {
  const report = Buffer.from(
    JSON.stringify({
      version: patch.version,
      icons: [],
      sha256: hash,
      bytes: bytes.length,
    })
  );
  const run = () => Effect.runPromise(snapshot(patch.version, false));
  read.mockRejectedValue(new Error("missing"));
  await expect(run()).rejects.toThrow("Missing dist");
  read
    .mockResolvedValueOnce(bytes)
    .mockResolvedValueOnce(report)
    .mockResolvedValueOnce(Buffer.from("bad"));
  await expect(run()).rejects.toThrow("Changed dry-run report");
  read
    .mockResolvedValueOnce(Buffer.alloc(bytes.length))
    .mockResolvedValueOnce(report)
    .mockResolvedValueOnce(Buffer.from(sha256(report)));
  await expect(run()).rejects.toThrow("Dist does not match");
});

test("rejects bundles above 64 MiB but allows exactly 64 MiB", async () => {
  const limit = 64 * 1024 * 1024;
  const run = () => Effect.runPromise(snapshot(patch.version, false));
  const oversized = Buffer.alloc(limit + 1);
  read
    .mockResolvedValueOnce(oversized)
    .mockResolvedValueOnce(Buffer.alloc(0))
    .mockResolvedValueOnce(Buffer.alloc(0));
  await expect(run()).rejects.toThrow("64 MiB");
  read
    .mockResolvedValueOnce(oversized.subarray(0, limit))
    .mockResolvedValueOnce(Buffer.alloc(0))
    .mockResolvedValueOnce(Buffer.alloc(0));
  await expect(run()).rejects.toThrow("Changed dry-run report");
});

test.each([
  ["--prod"],
  ["--prod", "--confirm-production=4.0.1-9"],
  ["--confirm-production=4.0.8-1"],
])("production arguments fail closed %s", (...args) => {
  const result = spawnSync(
    "bun",
    ["--no-env-file", "scripts/ingest/src/release.ts", "publish", ...args],
    { encoding: "utf8", env: { PATH: process.env.PATH } }
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Production requires");
});

test("a lost response replays the batch before advancing", async () => {
  const server = await mock("once");
  try {
    await server.run();
    expect(server.writes).toEqual(["gameEntities", ...order]);
    expect(server.state.active).toBe(version);
  } finally {
    server.close();
  }
});

test("configuration errors never echo raw values", () => {
  const result = spawnSync(
    "bun",
    ["--no-env-file", "scripts/ingest/src/release.ts", "activate", version],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        CONVEX_SITE_URL: "invalid-mock-canary",
        INGEST_API_SECRET: "mock-canary",
      },
    }
  );
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).not.toContain("mock-canary");
});

test.each([
  ["https://example-1.eu-west-1.convex.site", "Release failed"],
  ["https://example-1.convex.site.evil.test", "Invalid Convex site"],
])("checks the Convex address %s before any request", (url, message) => {
  // The storage fields are missing, so an accepted address stops there.
  const result = spawnSync(
    "bun",
    ["--no-env-file", "scripts/ingest/src/release.ts", "publish"],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        CONVEX_SITE_URL: url,
        INGEST_API_SECRET: "mock-canary",
      },
    }
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(message);
});

const generate = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execFileSync: generate,
}));

const templates = "[18446744073709551615]";
function runScanner(
  target: Awaited<ReturnType<typeof mock>>["target"],
  fault = ""
) {
  const manifest = JSON.stringify({
    hashAlgorithm: { name: "dct", version: 1 },
    models: [{ sha256: hash }],
    templateBundle: { sha256: hash },
  });
  const files = new Map([
    [`dist/${iconKey}`, bytes],
    [`dist/${version}/inference.onnx`, Buffer.from("model")],
    ["scripts/ingest/Apache-2.0.txt", Buffer.from("license")],
    [`dist/${version}/LICENSE.txt`, Buffer.from("license")],
    [`dist/${version}/panel-hashes.json`, Buffer.from(templates)],
    [
      `dist/${version}/scanner-manifest.json`,
      Buffer.from(
        fault === "changed hashAlgorithm"
          ? manifest.replace("dct", "other")
          : manifest
      ),
    ],
  ]);
  if (fault === "missing icon") {
    files.delete(`dist/${iconKey}`);
  }
  read.mockReset().mockImplementation((path: string) => {
    const data = files.get(path);
    return data ? Promise.resolve(data) : Promise.reject(new Error(path));
  });
  generate
    .mockReset()
    .mockReturnValue(JSON.stringify({ manifest, templates, hash }));
  if (fault === "wrong model hash") {
    generate.mockImplementationOnce(() => {
      throw new Error("OCR model SHA-256 mismatch");
    });
  }
  return Effect.runPromise(
    Effect.gen(function* () {
      yield* checkedIcons(
        sampleBundle,
        [
          {
            id: fault === "unknown entity" ? "missing" : itemSlug,
            assets: [{ key: iconKey, source: "alt3ri" }],
          },
        ],
        false,
        "dist"
      );
      const scanner = yield* scannerFiles(version, target.publicUrl, false);
      yield* publish(release, target, scanner);
    })
  );
}

test.each([
  ["missing icon", "Missing or corrupt icon"],
  ["unknown entity", "mismatched icon"],
  ["wrong model hash", "model SHA-256"],
  ["changed hashAlgorithm", "scanner-manifest.json"],
] as const)("scanner stops before any write for %s", async (fault, message) => {
  const server = await mock("success");
  try {
    await expect(runScanner(server.target, fault)).rejects.toThrow(message);
    expect(server.objects.size).toBe(0);
    expect(server.writes).toEqual([]);
    expect(server.state.active).toBe("4.0.7-1");
  } finally {
    server.close();
  }
});

test("scanner replay adds four assets and resends every row", async () => {
  const server = await mock("success");
  const { objects, target, writes, state } = server;
  try {
    const prefix = `game-data/${version}`;
    objects.set(`/private/${prefix}/${hash}.json`, bytes);
    objects.set(`/private/versions/${version}.sha256`, Buffer.from(hash));
    await runScanner(target);
    await runScanner(target);
    expect(objects.size).toBe(6);
    expect(
      objects
        .get(`/private/${prefix}/scanner/${hash}/panel-hashes.json`)
        ?.toString()
    ).toBe(templates);
    // The rows go out again, because an earlier publication may have stopped halfway.
    expect(writes).toEqual([...order, ...order]);
    expect(state.active).toBe(version);
    expect(state.versions).toEqual([
      {
        version,
        releasedAt,
        gameDataHash: hash,
        gameDataUrl: `${target.publicUrl.href}${prefix}/${hash}.json`,
        manifestHash: hash,
        manifestUrl: `${target.publicUrl.href}${prefix}/scanner/${hash}/scanner-manifest.json`,
      },
    ]);
  } finally {
    server.close();
  }
});
