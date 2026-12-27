import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import golden from "../../../tests/golden/bundle/valid.json";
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
