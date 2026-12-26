# Convex Backend (`convex/`)

## Security & Tenant Isolation

- **Every user-data query/mutation must enforce ownership.** Authenticate web calls via `@convex-dev/better-auth` and desktop HTTP actions via `Authorization: Bearer <token>` hashed against `syncTokens.by_token_hash`.
- Never trust client-supplied `userId` arguments—derive `userId` exclusively from the verified session or hashed sync token.
- **Zero LLM key storage:** Never add tables, fields, or HTTP proxies that accept or persist user BYOK LLM keys.
- `POST /api/sync/diff` is idempotent by `(deviceId, batchId)` and writes by `(userId, instanceId)` or `(userId, resonatorId)`. Use `fingerprint` only as a non-unique matching hint. `POST /api/sync/pulls` is idempotent by `(userId, pullHash)`.

## Data & Environment Conventions

- Declare explicit `args` and `returns` validators for queries, mutations, and actions. HTTP actions lack these validators, so validate the request body explicitly. Prefer indexed queries (`.withIndex(...)`) over `.filter(...)` on user tables (`echoes`, `convenePulls`).
- Server secrets (`BETTER_AUTH_SECRET`, OAuth secrets, `INGEST_API_SECRET`) live in Convex deployment env (`bunx convex env set`), never in `apps/web/.env.local`.
- Use Convex MCP read-only queries (`runOneoffQuery`, `logs`, `functionSpec`) against the dev deployment only.

## Verification

- Run `bunx vitest run --project convex` (`convex-test`) covering both happy-path sync and negative cross-tenant authorization cases (User A cannot read or mutate User B's rows).
- Pass modules explicitly: `convexTest(schema, import.meta.glob("./**/*.{ts,js}"))`. The `!(*.*.*)*.*s` glob in the Convex docs matches nothing under Vitest 5.
- Before finishing auth or schema changes, run the `/convex-authz` and `/convex-reviewer` skills.
