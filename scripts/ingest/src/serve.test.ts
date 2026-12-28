import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";
import { sha256 } from "./publish";
import { serveAsset } from "./serve";

test("serves scanner bytes only when they match the requested digest", async () => {
  const root = await mkdtemp(`${tmpdir()}/serve-`);
  const version = "4.0.8-2";
  const dir = `${root}/${version}`;
  await mkdir(dir);
  const model = Buffer.from("model");
  const license = Buffer.from("license");
  const panel = Buffer.from("templates");
  const manifest = Buffer.from("{}");
  const modelHash = sha256(model);
  const panelHash = sha256(panel);
  const manifestHash = sha256(manifest);
  await Promise.all([
    writeFile(`${dir}/inference.onnx`, model),
    writeFile(`${dir}/LICENSE.txt`, license),
    writeFile(`${dir}/panel-hashes.json`, panel),
    writeFile(`${dir}/scanner-manifest.json`, manifest),
    writeFile(
      `${dir}/scanner-keys.txt`,
      [
        `game-data/${version}/scanner/${modelHash}/LICENSE.txt`,
        `game-data/${version}/scanner/${modelHash}/inference.onnx`,
        `game-data/${version}/scanner/${panelHash}/panel-hashes.json`,
        `game-data/${version}/scanner/${manifestHash}/scanner-manifest.json`,
      ].join("\n")
    ),
  ]);
  const request = (name: string, hash: string) =>
    serveAsset(
      new Request(
        `http://127.0.0.1:8787/game-data/${version}/scanner/${hash}/${name}`
      ),
      root
    );
  expect((await request("LICENSE.txt", modelHash)).status).toBe(200);
  expect((await request("panel-hashes.json", panelHash)).status).toBe(200);
  await writeFile(`${dir}/panel-hashes.json`, "changed");
  expect((await request("panel-hashes.json", panelHash)).status).toBe(404);
  await writeFile(`${dir}/inference.onnx`, "other model");
  expect((await request("LICENSE.txt", modelHash)).status).toBe(404);
});
