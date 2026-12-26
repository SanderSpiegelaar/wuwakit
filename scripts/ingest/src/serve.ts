import { file, serve } from "bun";
import cors from "../cors.json";
import { sha256 } from "./publish";

const path =
  /^\/game-data\/(?<version>\d+\.\d+\.\d+-[1-9]\d*)\/(?<hash>[a-f0-9]{64})\.json$/u;
const server = serve({
  hostname: "127.0.0.1",
  port: 8787,
  async fetch(request) {
    const match = path.exec(new URL(request.url).pathname)?.groups;
    if (!(match && ["GET", "HEAD"].includes(request.method))) {
      return new Response(null, { status: 404 });
    }
    const bytes = await file(`dist/${match.version}/game-data.json`)
      .bytes()
      .catch(() => null);
    if (!bytes || sha256(bytes) !== match.hash) {
      return new Response(null, { status: 404 });
    }
    const headers = new Headers({
      "Content-Type": "application/json",
      Vary: "Origin",
    });
    const origin = request.headers.get("Origin");
    if (origin && cors[0]?.AllowedOrigins.includes(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
    }
    return new Response(request.method === "HEAD" ? null : bytes, { headers });
  },
});
console.log(server.url.href);
