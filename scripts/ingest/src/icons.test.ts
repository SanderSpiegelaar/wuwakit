import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import golden from "../../../tests/golden/bundle/valid.json";
import patch from "../patch.json";
import { cache } from "./cache";
import { resolveIcons, webpPath } from "./icons";
import { checkedIcons, sha256 } from "./publish";
import { serveAsset } from "./serve";

const path = "/Game/Aki/UI/UIResources/Common/Image/T_X.T_X";
const inspect = async () => ({ format: "webp", width: 76, height: 76 });
const bytes = await readFile(
  new URL("../samples/icons/icon.webp", import.meta.url)
);
const key = `icons/${sha256(bytes)}.webp`;

test("maps only game textures and records primary misses before credited fallback", async () => {
  expect(webpPath(path)).toBe("UIResources/Common/Image/T_X.webp");
  expect(() => webpPath(path.replace("Common", ".."))).toThrow();
  expect(() => webpPath(`${path}1`)).toThrow();
  const owner = { names: { en: "Test" }, assetKeys: ["old"] };
  const get = vi.fn(async (source: string) =>
    source === "alt3ri" ? null : bytes
  );
  const dir = await mkdtemp(`${tmpdir()}/icons-`);
  const plan = [
    {
      owner,
      id: "echo-1",
      paths: { Icon: path },
      fallback: "images/echoes/Test.webp",
    },
  ];
  const result = await Effect.runPromise(resolveIcons(plan, dir, inspect, get));
  expect(result).toMatchObject([
    { missing: ["Icon"], assets: [{ key, source: "tools_assets" }] },
  ]);
  expect(owner.assetKeys).toEqual([key]);
  get.mockClear();
  const missing = await Effect.runPromise(
    resolveIcons(plan, dir, inspect, get, { alt3ri: "credit" })
  );
  expect(get).toHaveBeenCalledTimes(1);
  expect(missing).toEqual([{ id: "echo-1", missing: ["Icon"], assets: [] }]);
  expect(owner.assetKeys).toEqual([]);
});

test("does not cache a wrong-format response and refetches an invalid cached positive", async () => {
  const name = `T_${randomUUID()}`;
  const gamePath = `/Game/Aki/UI/UIResources/Common/Image/${name}.${name}`;
  const file = `${cache}/${patch.alt3ri}/${webpPath(gamePath)}`;
  const png = Buffer.from("not a webp");
  const inspectImage = (data: Buffer) =>
    Promise.resolve({
      format: data.equals(png) ? "png" : "webp",
      width: 76,
      height: 76,
    });
  const owner = { names: { en: "Cache" }, assetKeys: [] as string[] };
  const plan = [{ id: "echo-cache", owner, paths: { Icon: gamePath } }];
  const dir = await mkdtemp(`${tmpdir()}/icons-`);
  let body = png;
  const fetchMock = vi.fn(() => Promise.resolve(new Response(body)));
  vi.stubGlobal("fetch", fetchMock);
  try {
    await expect(
      Effect.runPromise(resolveIcons(plan, dir, inspectImage))
    ).rejects.toThrow("Invalid icon");
    await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
    body = bytes;
    const result = await Effect.runPromise(
      resolveIcons(plan, dir, inspectImage)
    );
    expect(result).toMatchObject([
      { id: "echo-cache", missing: [], assets: [{ key, source: "alt3ri" }] },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await writeFile(file, png);
    fetchMock.mockClear();
    const refetched = await Effect.runPromise(
      resolveIcons(plan, dir, inspectImage)
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(refetched[0]?.assets[0]?.key).toBe(key);
    const counted = vi.fn(inspectImage);
    await Effect.runPromise(resolveIcons(plan, dir, counted));
    expect(counted).toHaveBeenCalledTimes(1);
  } finally {
    await rm(file, { force: true });
    vi.unstubAllGlobals();
  }
});

test("serves only verified relative URLs and rejects damaged dist before upload", async () => {
  const root = await mkdtemp(`${tmpdir()}/icons-`);
  const dir = `${root}/4.0.8-2`;
  const bundle = structuredClone(golden) as unknown as GameDataBundle;
  const [item] = bundle.entities.items;
  if (!item) {
    throw new Error("Missing sample");
  }
  bundle.entities = {
    items: [item],
    weapons: [],
    resonators: [],
    echoes: [],
    sonatas: [],
  };
  const plan = [
    { id: item.entity.slug, owner: item.entity, paths: { Icon: path } },
  ];
  const report = await Effect.runPromise(
    resolveIcons(plan, dir, inspect, async () => bytes)
  );
  const check = (prod = false) =>
    Effect.runPromise(checkedIcons(bundle, report, prod, dir));
  expect(await check()).toEqual([{ key, hash: sha256(bytes), bytes }]);
  await expect(check(true)).rejects.toThrow("unapproved");
  const url = new URL(
    key,
    `http://127.0.0.1:8787/game-data/4.0.8-2/${sha256(bytes)}.json`
  );
  const request = (method: string) =>
    serveAsset(
      new Request(url, {
        method,
        headers: { Origin: "http://localhost:3000" },
      }),
      root
    );
  const response = await request("GET");
  expect(response.headers.get("Content-Type")).toBe("image/webp");
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
    "http://localhost:3000"
  );
  expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  expect((await request("HEAD")).body).toBeNull();
  expect((await request("POST")).status).toBe(404);
  await writeFile(`${dir}/${key}`, "corrupt");
  expect((await request("GET")).status).toBe(404);
  await expect(check()).rejects.toThrow("corrupt");
});
