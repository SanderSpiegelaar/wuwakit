import { readFile } from "node:fs/promises";
import cors from "../cors.json";
import { contentType, sha256 } from "./publish";

const path =
  /^\/game-data\/(?<version>\d+\.\d+\.\d+-[1-9]\d*)\/(?:(?<bundle>[a-f0-9]{64})\.json|icons\/(?<icon>[a-f0-9]{64})\.(?<format>webp|png)|scanner\/(?<scannerHash>[a-f0-9]{64})\/(?<scanner>panel-hashes\.json|scanner-manifest\.json|inference\.onnx|LICENSE\.txt))$/u;
export async function serveAsset(request: Request, root = "dist") {
  const { pathname } = new URL(request.url);
  const match = path.exec(pathname)?.groups;
  if (!(match && ["GET", "HEAD"].includes(request.method))) {
    return new Response(null, { status: 404 });
  }
  if (match.scanner) {
    const keys = await readFile(
      `${root}/${match.version}/scanner-keys.txt`,
      "utf8"
    ).catch(() => "");
    if (!keys.split("\n").includes(pathname.slice(1))) {
      return new Response(null, { status: 404 });
    }
  }
  const name =
    match.scanner ??
    (match.bundle ? "game-data.json" : `icons/${match.icon}.${match.format}`);
  const bytes = await readFile(`${root}/${match.version}/${name}`).catch(
    () => null
  );
  const hash = await (match.scanner === "LICENSE.txt"
    ? readFile(`${root}/${match.version}/inference.onnx`).then(
        sha256,
        () => null
      )
    : bytes && sha256(bytes));
  if (!bytes || hash !== (match.bundle ?? match.icon ?? match.scannerHash)) {
    return new Response(null, { status: 404 });
  }
  const headers = new Headers({
    "Content-Type": contentType(name),
    Vary: "Origin",
  });
  const origin = request.headers.get("Origin");
  if (origin && cors[0]?.AllowedOrigins.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return new Response(request.method === "HEAD" ? null : bytes, { headers });
}

if (import.meta.main) {
  const { serve } = await import("bun");
  const server = serve({
    hostname: "127.0.0.1",
    port: 8787,
    fetch: (request) => serveAsset(request),
  });
  console.log(server.url.href);
}
