import { readFile } from "node:fs/promises";
import cors from "../cors.json";
import { contentType, sha256 } from "./publish";

const path =
  /^\/game-data\/(?<version>\d+\.\d+\.\d+-[1-9]\d*)\/(?:(?<bundle>[a-f0-9]{64})\.json|icons\/(?<icon>[a-f0-9]{64})\.(?<format>webp|png))$/u;
export async function serveAsset(request: Request, root = "dist") {
  const match = path.exec(new URL(request.url).pathname)?.groups;
  if (!(match && ["GET", "HEAD"].includes(request.method))) {
    return new Response(null, { status: 404 });
  }
  const name = match.bundle
    ? "game-data.json"
    : `icons/${match.icon}.${match.format}`;
  const bytes = await readFile(`${root}/${match.version}/${name}`).catch(
    () => null
  );
  if (!bytes || sha256(bytes) !== (match.bundle ?? match.icon)) {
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
