import { strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import * as adapter from "@convex-dev/better-auth/adapter";
import type { BrowserContext, Page } from "@playwright/test";
import { makeFunctionReference } from "convex/server";
import type { Value } from "convex/values";
import { ConvexError } from "convex/values";
import { convexTest } from "convex-test";
import { createServer } from "vite";
import { api } from "../../../convex/_generated/api";
import * as account from "../../../convex/account";
import * as devices from "../../../convex/devices";
import * as gameData from "../../../convex/gameData";
import schema from "../../../convex/schema";
import * as sync from "../../../convex/sync";
import { signIn } from "./fixtures";

// Load the repo's import.meta.glob fixtures before entering Convex transactions.
// Vite's lazy imports use timers, which convex-test forbids inside mutations.
async function backend() {
  const vite = await createServer({
    root: fileURLToPath(new URL("../../../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null },
    ssr: { noExternal: ["@convex-dev/better-auth"] },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { asUser } = (await vite.ssrLoadModule(
      "/convex/test.setup.ts"
    )) as typeof import("../../../convex/test.setup");
    const auth = await vite.ssrLoadModule("@convex-dev/better-auth/test");
    const generated = { "./_generated/api.js": async () => ({ api }) };
    const db = convexTest(schema, {
      ...generated,
      "./account.ts": async () => account,
      "./gameData.ts": async () => gameData,
      "./devices.ts": async () => devices,
      "./sync.ts": async () => sync,
    });
    db.registerComponent("betterAuth", auth.default.schema, {
      ...generated,
      "./adapter.ts": async () => adapter,
    });
    return () => asUser(db, "rover");
  } finally {
    await vite.close();
  }
}

export async function setup(context: BrowserContext, baseURL?: string) {
  const createUser = await backend();
  const iat = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({ iat, exp: iat + 3600 })
  ).toString("base64url");
  async function login() {
    await signIn(context, baseURL);
    await context.route("**/api/auth/convex/token", (route) =>
      route.fulfill({ json: { token: `test.${payload}.test` } })
    );
    return createUser();
  }
  let current = await login();
  const subscribers = new Set<() => Promise<void>>();
  const refreshAll = () =>
    Promise.all([...subscribers].map((update) => update()));
  const answers: (boolean | undefined)[] = [];
  const frames: string[] = [];
  const imports = { attempts: 0, failAt: 0, failPairing: false };
  const gate = { opened: Promise.resolve() };
  const cycles: { ready: Promise<void>; fail: boolean } = {
    ready: Promise.resolve(),
    fail: false,
  };
  // Bridge the browser's Convex socket to the real in-memory handlers.
  await context.routeWebSocket("ws://127.0.0.1:3210/**", (socket) => {
    const user = current;
    let version = { querySet: 0, identity: 0, ts: "AAAAAAAAAAA=" };
    const cycleIds = new Set<number>();
    let pairingId: number | undefined;
    const queries = new Map<number, () => Promise<unknown>>();
    function transition(modifications: unknown[], changes = {}) {
      const endVersion = { ...version, ...changes };
      socket.send(
        JSON.stringify({
          type: "Transition",
          startVersion: version,
          endVersion,
          modifications,
        })
      );
      version = endVersion;
    }
    async function refresh(changes = {}, ids = [...queries.keys()]) {
      const updates = await Promise.all(
        ids.map(async (queryId) => {
          if (cycleIds.has(queryId)) {
            await cycles.ready;
          }
          if (
            (cycleIds.has(queryId) && cycles.fail) ||
            (queryId === pairingId && imports.failPairing)
          ) {
            return {
              type: "QueryFailed",
              queryId,
              errorMessage: "Query failed",
              errorData: null,
              logLines: [],
              journal: null,
            };
          }
          return {
            type: "QueryUpdated",
            queryId,
            value: await queries.get(queryId)?.(),
            logLines: [],
            journal: null,
          };
        })
      );
      transition(updates, changes);
    }
    subscribers.add(refresh);
    socket.onClose(() => {
      subscribers.delete(refresh);
    });
    function modify(
      changes: Array<{
        type: string;
        queryId: number;
        udfPath: string;
        args: Record<string, Value>[];
      }>
    ) {
      const added: number[] = [];
      for (const change of changes) {
        const { queryId, udfPath } = change;
        if (change.type === "Remove") {
          queries.delete(queryId);
          cycleIds.delete(queryId);
          continue;
        }
        if (udfPath === "devices:pairingState") {
          pairingId = queryId;
        }
        if (udfPath === "gameData:activeCycles") {
          cycleIds.add(queryId);
        }
        const [args] = change.args;
        const query = makeFunctionReference<"query">(udfPath);
        queries.set(queryId, () => user.query(query, args));
        added.push(queryId);
      }
      return added;
    }
    async function execute(
      type: string,
      path: string,
      args: Record<string, Value>
    ) {
      if (type === "Mutation") {
        if (path === "account:applyImport") {
          imports.attempts += 1;
          await gate.opened;
          if (imports.attempts === imports.failAt) {
            throw new ConvexError({ code: "TEST_FAILURE" });
          }
        } else if (path !== "account:setMaterial") {
          strictEqual(path, "devices:revoke");
        }
        return user.mutation(makeFunctionReference<"mutation">(path), args);
      }
      if (path === "devices:pair") {
        answers.push(args.sameGameAccount as boolean | undefined);
        await gate.opened;
      } else {
        strictEqual(path, "devices:deleteAccount");
      }
      return user.action(makeFunctionReference<"action">(path), args);
    }
    socket.onMessage(async (raw) => {
      const text = raw.toString();
      frames.push(text);
      const message = JSON.parse(text);
      if (message.type === "Authenticate") {
        transition([], { identity: message.baseVersion + 1 });
      } else if (message.type === "ModifyQuerySet") {
        const added = modify(message.modifications);
        await refresh({ querySet: message.newVersion }, added);
      } else if (message.type === "Action" || message.type === "Mutation") {
        const {
          requestId,
          udfPath,
          args: [args],
        } = message;
        let result: unknown;
        try {
          result = await execute(message.type, udfPath, args);
        } catch (error) {
          if (
            udfPath !== "account:applyImport" ||
            !(error instanceof ConvexError)
          ) {
            throw error;
          }
          socket.send(
            JSON.stringify({
              type: "MutationResponse",
              requestId,
              success: false,
              result: JSON.stringify(error.data),
              errorData: error.data,
              logLines: [],
            })
          );
          return;
        }
        socket.send(
          JSON.stringify({
            type: `${message.type}Response`,
            requestId,
            success: true,
            result,
            ts: version.ts,
            logLines: [],
          })
        );
        await refreshAll();
      }
    });
  });
  return {
    user: current,
    answers,
    cycles,
    frames,
    imports,
    gate,
    refreshAll,
    async signInAgain() {
      current = await login();
      return current;
    },
  };
}

export async function publishBundle(
  user: Awaited<ReturnType<typeof setup>>["user"],
  target: BrowserContext | Page,
  url: string,
  body: string | Buffer,
  version: string
) {
  await user.run((ctx) =>
    ctx.db.insert("gameVersions", {
      version,
      isActive: true,
      releasedAt: 1,
      gameDataUrl: url,
      gameDataHash: createHash("sha256").update(body).digest("hex"),
    })
  );
  await target.route(url, (route) =>
    route.fulfill({
      body,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
    })
  );
}
