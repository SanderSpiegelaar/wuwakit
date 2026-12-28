import { betterAuth } from "better-auth/minimal";
import { testUtils } from "better-auth/plugins";
import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { validate } from "convex-helpers/validators";
import type { DiffError } from "../packages/shared-types/src/generated/DiffError";
import { api, internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";
import { env, httpAction } from "./_generated/server";
import { authComponent, authOptions, createAuth } from "./auth";
import { hashToken } from "./devices";
import { activation, batch, wellFormed } from "./ingest";
import { parsePulls } from "./pulls";
import { parseDiff } from "./sync";

const http = httpRouter();
authComponent.registerRoutesLazy(http, createAuth);

async function authorizedIngest(request: Request) {
  const expected = env.INGEST_API_SECRET;
  const header = request.headers.get("Authorization");
  if (!(expected && header?.startsWith("Bearer "))) {
    return false;
  }
  const digest = async (value: string) =>
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
    );
  const [given, stored] = await Promise.all([
    digest(header.slice(7)),
    digest(expected),
  ]);
  let difference = 0;
  for (const [i, byte] of given.entries()) {
    // biome-ignore lint/suspicious/noBitwiseOperators: compare all 32 digest bytes without short-circuiting.
    difference |= byte ^ (stored[i] ?? 0);
  }
  return difference === 0;
}

const maxBytes = 4 * 1024 * 1024;

async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) {
    return null;
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (true) {
    // biome-ignore lint/performance/noAwaitInLoops: stop reading as soon as the byte limit is exceeded.
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return JSON.parse(await new Blob(chunks).text());
}

async function syncToken(ctx: ActionCtx, request: Request) {
  const header = request.headers.get("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return null;
  }
  const tokenHash = await hashToken(header.slice(7));
  return (await ctx.runQuery(internal.sync.authorized, { tokenHash }))
    ? tokenHash
    : null;
}

function syncError(body?: DiffError) {
  return body
    ? Response.json(body, { status: 400 })
    : new Response(null, { status: 401 });
}

http.route({
  path: "/api/sync/pulls",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const tokenHash = await syncToken(ctx, request);
    if (!tokenHash) {
      return syncError();
    }
    const input = await readBody(request).catch(() => undefined);
    const parsed = parsePulls(input);
    if ("error" in parsed) {
      return syncError(parsed);
    }
    const result = await ctx.runMutation(internal.pulls.applyPulls, {
      tokenHash,
      ...parsed,
    });
    return result ? Response.json(result) : syncError();
  }),
});

http.route({
  path: "/api/sync/diff",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const tokenHash = await syncToken(ctx, request);
    if (!tokenHash) {
      return syncError();
    }
    const input = await readBody(request).catch(() => undefined);
    if (input === undefined) {
      return syncError({
        error: { code: "INVALID_JSON", path: "$", message: "Invalid JSON" },
      });
    }
    const diff = parseDiff(input);
    if ("error" in diff) {
      return syncError(diff);
    }
    try {
      const result = await ctx.runMutation(internal.sync.applyDiff, {
        tokenHash,
        ...diff,
      });
      return result ? Response.json(result) : syncError();
    } catch (error) {
      if (error instanceof ConvexError) {
        return syncError(error.data as DiffError);
      }
      throw error;
    }
  }),
});

http.route({
  path: "/api/ingest/batch",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    if (!(await authorizedIngest(request))) {
      return new Response(null, { status: 401 });
    }
    const input = await readBody(request).catch(() => null);
    if (
      !validate(batch, input) ||
      input.rows.length > 500 ||
      !wellFormed(input)
    ) {
      return new Response(null, { status: 400 });
    }
    await ctx.runMutation(internal.ingest.upsert, { input });
    return new Response(null, { status: 200 });
  }),
});

http.route({
  path: "/api/ingest/activate",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    if (!(await authorizedIngest(request))) {
      return new Response(null, { status: 401 });
    }
    const input = await readBody(request).catch(() => null);
    if (!validate(activation, input)) {
      return new Response(null, { status: 400 });
    }
    const found = await ctx.runMutation(internal.ingest.activate, input);
    return new Response(null, { status: found ? 200 : 404 });
  }),
});

http.route({
  path: "/api/manifest/latest",
  method: "GET",
  handler: httpAction(async (ctx) => {
    const current = await ctx.runQuery(api.gameData.activeVersion, {});
    return current
      ? Response.json(current)
      : new Response(null, { status: 404 });
  }),
});

const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/u;
if (
  env.BROWSER_TESTS === "1" &&
  loopback.test(env.CONVEX_CLOUD_URL) &&
  loopback.test(env.CONVEX_SITE_URL) &&
  loopback.test(env.SITE_URL ?? "")
) {
  http.route({
    path: "/test/session",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      if (
        request.headers.get("X-Browser-Test") !== "1" ||
        (await request.text())
      ) {
        return new Response(null, { status: 400 });
      }
      const options = authOptions(ctx);
      const auth = betterAuth({
        ...options,
        plugins: [...options.plugins, testUtils()],
      });
      const { test } = await auth.$context;
      const user = await test.saveUser(test.createUser());
      const cookies = await test.getCookies({ userId: user.id });
      return Response.json(cookies, {
        headers: { "Cache-Control": "no-store" },
      });
    }),
  });
}
export default http;
