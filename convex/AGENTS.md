# Convex Backend (`convex/`)

## Security & Tenant Isolation

- **Every user-data query/mutation must enforce ownership.** Authenticate web calls via `@convex-dev/better-auth` and desktop HTTP actions via `Authorization: Bearer <token>` hashed against `syncTokens.by_token_hash`.
- Never trust client-supplied `userId` arguments—derive `userId` exclusively from the verified session or hashed sync token.
- **Zero LLM key storage:** Never add tables, fields, or HTTP proxies that accept or persist user BYOK LLM keys.
- All sync mutations (`POST /api/sync/diff`, `POST /api/sync/pulls`) must be strictly idempotent by `fingerprint` or `pullHash`.

## Data & Environment Conventions

- Every public function must declare explicit `args` and `returns` validators. Prefer indexed queries (`.withIndex(...)`) over `.filter(...)` on user tables (`echoes`, `convenePulls`).
- Server secrets (`BETTER_AUTH_SECRET`, OAuth secrets, `INGEST_API_SECRET`) live in Convex deployment env (`bunx convex env set`), never in `apps/web/.env.local`.
- Use Convex MCP read-only queries (`runOneoffQuery`, `logs`, `functionSpec`) against the dev deployment only.

## Verification

- Run `bunx convex test` (`convex-test`) covering both happy-path sync and negative cross-tenant authorization cases (User A cannot read or mutate User B's rows).
- Before finishing auth or schema changes, run the `/convex-authz` and `/convex-reviewer` skills.
