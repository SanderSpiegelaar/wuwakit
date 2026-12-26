# Backend tickets

Everything in `convex/`: tables, sign-in, device pairing, sync, the Convex side of ingestion, and the account and game-data functions. The guides are [Local state and Convex sync](../backend/sync.md), [Game data](../backend/game-data.md#convex-tables), and [Saving imports](../web/dashboard.md#browser-imports). Phase 3 has no backend work.

| ID | Title | Phase | Size (S/M/L) | Needs |
| --- | --- | --- | --- | --- |
| BACK-01 | Add game-data tables and a working Convex test setup | 1 | M | none |
| BACK-02 | Wire Better Auth and derive the user from the session | 1 | M | BACK-01 |
| BACK-03 | Accept ingestion batches | 1 | M | BACK-01, DATA-03 |
| BACK-04 | Activate a version and serve it | 1 | M | BACK-03 |
| BACK-05 | Store WOS records per user and list them | 2 | M | BACK-02, CORE-02 |
| BACK-06 | Pair, list, and revoke a device | 2 | L | BACK-05 |
| BACK-07 | Apply sync batches from the desktop | 2 | L | BACK-06, CORE-04 |
| BACK-08 | Store Convene pulls and coverage | 2 | L | BACK-06, CORE-04 |
| BACK-09 | Measure a 3,000-Echo account on real Convex | 2 | M | BACK-07, BACK-08 |
| BACK-10 | Save browser imports with `applyImport` | 4 | M | BACK-06, BACK-09 |
| BACK-11 | Store material balances | 4 | S | BACK-06 |
| BACK-12 | Ingest and serve guides, cycles, and banners | 4 | M | BACK-04, CORE-13 |

## Limits that shape these tickets

Checked on December 26, 2026 against the [Convex limits](https://docs.convex.dev/production/state/limits), the [backend source](https://github.com/get-convex/convex-backend/blob/main/crates/database/src/transaction.rs), and the installed `convex-test` 0.0.76.

| Limit | Value | Consequence |
| --- | --- | --- |
| Index ranges read per transaction | 4,096 | In the backend source, each `db.delete`, `db.replace`, and `db.patch` also reads its row by ID, which uses one range. Look up plus replace costs two per record, so a naive import stops near 2,000 records. |
| Documents per transaction | 32,000 scanned, 16,000 written | Reading a row and then deleting it scans it twice. |
| Bytes per transaction | 16 MiB read, 16 MiB written | A 3,000-Echo bag should fit. BACK-09 measures it. |
| Other | 1 MiB per document, 8,192 array elements, 16 MiB of function arguments, 1 second of user code | Applies to `payloadJson`, ingestion batches, and imports. |

`convex-test` enforces limits only with `convexTest({ schema, modules, transactionLimits: true })`. Even then, 0.0.76 does not count the range that a delete, replace, or patch uses. A green large-inventory test there is not proof. BACK-09 is.

## BACK-01 · Add game-data tables and a working Convex test setup

**Phase** 1 · **Size** M · **Needs** none

**Goal.** `convex/` has a schema, one tested public query, and a type check that runs in `just verify-web`.

**Do.**

- Today `convex/` holds only `_generated/` and `tsconfig.json`. The root `vitest.config.ts` already has a `convex` project.
- Add `convex/schema.ts` with `gameVersions` and `gameEntities`, their fields, and their indexes from [Convex tables](../backend/game-data.md#convex-tables). The manifest fields are optional.
- Add `convex/gameData.ts:activeVersion`, a public query that returns the active row or `null`.
- Load test modules as [`convex/AGENTS.md`](../../convex/AGENTS.md) says. The glob in the Convex docs matches nothing here.
- `bun run typecheck` runs Turborepo over workspaces, and `convex/` is not one. Add `tsc -p convex` to the root script.
- Commit `convex/_generated/`, so CI can type check without a deployment.
- **Owner action:** a Convex dev deployment, and its deploy key in the root `.env`.

**Done when.**

- `bunx vitest run --project convex` covers `activeVersion` with no row, only inactive rows, and one active row.
- A deliberate type error in `convex/` fails `bun run typecheck`.

## BACK-02 · Wire Better Auth and derive the user from the session

**Phase** 1 · **Size** M · **Needs** BACK-01

**Goal.** A player can sign in with a configured provider, and server code gets the user ID only from the session. The [build plan](../plan.md#before-game-math) lists Better Auth as part of the workspace, and all Phase 2 work depends on it.

**Do.**

- Install `@convex-dev/better-auth` and `better-auth`. Version 0.13.1 of the component requires `better-auth` `>=1.7.25 <1.8.0`. Follow the [Next.js guide](https://labs.convex.dev/better-auth/framework-guides/next) for `convex.config.ts`, `auth.config.ts`, `auth.ts`, and the routes in `http.ts`.
- Offer Discord, Google, and GitHub only. Register a provider only when both of its variables are set. Leave email and password off.
- Add `requireUserId(ctx)`, built on `authComponent.getAuthUser`. That call checks the stored session. `ctx.auth.getUserIdentity()` alone does not, so a signed-out token would still work until it expires.
- Every user function calls `requireUserId`. None accepts a `userId` argument.
- Register the component in tests with `register` from `@convex-dev/better-auth/test`. It uses `import.meta.glob`, so Vitest may have to inline the package. Settle this first: every later tenant test needs it.
- Add a session helper for browser tests, for example with Better Auth's `testUtils`. It must work only against a local deployment and be absent from the production config. WEB-02 needs it.
- Add a test helper `asUser(t, name)` that creates a user and session row and returns `t.withIdentity(...)` with the matching `subject` and `sessionId`.
- **Owner action:** OAuth apps for the three providers with the callback in `.env.convex.example`, and the server variables set in the deployment.

**Done when.**

- Tests cover `requireUserId` with no identity, a valid session, an expired session, and a deleted session.
- One provider completes sign-in on the dev deployment.
- `/convex-authz` reports no open finding.

**Not included.** Sign-in UI and the Next.js route handler, which belong to WEB.

## BACK-03 · Accept ingestion batches

**Phase** 1 · **Size** M · **Needs** BACK-01, DATA-03

**Goal.** The pipeline can upload game data repeatedly without duplicates or half-written batches.

**Do.**

- Add `POST /api/ingest/batch` in `convex/http.ts` and an internal mutation in `convex/ingest.ts`, following the [ingestion route](../backend/game-data.md#ingestion-route). Start with `gameVersions` and `gameEntities`.
- Compare SHA-256 digests of the given and expected secret in constant time. If `INGEST_API_SECRET` is not set, reject every request.
- Validate all rows before the first write. HTTP actions have no argument validators. Use `validate` from `convex-helpers/validators`, so one Convex validator serves the table, the mutation, and this check.
- Refuse a row that contains `isActive`. A new version starts inactive, and an upsert keeps the stored value.
- An upsert replaces the whole row. A later run that adds the manifest fields must send the bundle fields again.
- Accept at most 500 rows and 4 MiB per request. Return 400 above that. DATA splits its uploads to fit.

**Done when.** Tests in `convex/ingest.test.ts` show:

- a missing or wrong secret gets 401, and so does any request when the variable is unset
- the same batch sent twice leaves one row per key
- one invalid row in a batch leaves the table unchanged
- a replay for the active version keeps it active
- an unknown table, 501 rows, and malformed JSON each get 400
- the DATA sample rows pass

## BACK-04 · Activate a version and serve it

**Phase** 1 · **Size** M · **Needs** BACK-03

**Goal.** One call switches every client to a new patch, and a bad patch leaves the last one in use.

**Do.**

- Add `POST /api/ingest/activate` with the same secret check. One mutation activates the version and deactivates any other. An unknown version gets 404 and changes nothing. Activating an older version is the rollback.
- Add the public `GET /api/manifest/latest` from the [HTTP contract](../backend/sync.md#http-contract). Leave out manifest fields that are not set yet. Return 404 when no version is active.
- Add `gameData.ts` queries for one entity by slug and a paginated list by kind. Both read the active version, so a half-uploaded patch is never visible.

**Done when.** Tests show:

- activating B after A leaves exactly one active version, also when the call is repeated
- a failed activation leaves A active and served
- activating A again restores it
- entity queries return nothing from an inactive version
- the public route returns only the five documented fields

## BACK-05 · Store WOS records per user and list them

**Phase** 2 · **Size** M · **Needs** BACK-02, CORE-02

**Goal.** A signed-in player can subscribe to their own Echoes, weapons, and Resonators, and to nobody else's.

**Do.**

- Add `convex/wos.ts` with handwritten validators for the three [records](../core/account.md#proposed-records), plus the range checks a validator cannot express, such as level by rarity and substat count. Reject unknown fields.
- Keep [unknown values](../core/account.md#unknown-values) intact. Only the instance and catalog IDs are required. `equippedBy: null` and `substats: []` are known values and differ from an absent field.
- Add a compile-time check that each validator type equals the generated type in `packages/shared-types`. Convex has no tuple validator, so compare `inherentSkills` and `minorNodes` as boolean arrays and check their lengths, 2 and 8, in the function.
- Add the `echoes`, `weapons`, and `resonators` tables and indexes from [Account tables](../backend/sync.md#account-tables). The server sets `updatedAt`.
- Add paginated queries to `convex/account.ts` in the order of the write-key index. A subscription to the whole bag would read about 3,000 rows again after every synced roll. With pages, only the changed page runs again. WEB loads all pages for the solver.
- Start `convex/tenant.test.ts` with a table of all public user functions. Each later ticket adds its functions there.

**Done when.**

- The CORE golden files give the same accept or reject result here as in Rust.
- Two users with identical inventory, including equal instance IDs, each list only their own rows.
- Every function in the tenant table throws without a session.
- `/convex-authz` and `/convex-reviewer` report no open finding.

## BACK-06 · Pair, list, and revoke a device

**Phase** 2 · **Size** L · **Needs** BACK-05

**Goal.** A player creates one device token, sees it once, and can revoke it. Pairing over existing data replaces it only after confirmation.

**Do.**

- Follow [Pairing and isolation](../backend/sync.md#pairing-and-isolation). Add the `syncTokens` table and `convex/devices.ts`.
- `pairingState` query: the current device, and whether the login holds any data. Never return `tokenHash`.
- `pair` action, with a device name and an optional answer to "same game account?". It is an action because the token needs secure randomness, and because one transaction cannot safely clear a large account. Steps:
  1. If data exists and there is no answer, stop and ask for confirmation. Change nothing.
  2. Delete the old token. Its next request gets a 401.
  3. Clear Echoes, weapons, and Resonators in internal mutations of at most 500 rows each. For another game account, also clear pull history, coverage, and material balances. BACK-08 and BACK-11 add their tables to this step.
  4. In one final mutation, check that no token exists and that the cleared tables are still empty, then store the SHA-256 hash.
  5. Return the raw token. Never store or log it, or pass it to another function.
- If the action stops halfway, the login has no device and part of its old data. Running `pair` again finishes the job.
- `revoke` deletes the row. Inventory stays.
- Add `resolveDevice(ctx, tokenHash)`. Sync mutations call it in the same transaction as their writes, so a revoked device cannot finish a late write.

**Done when.** Tests in `convex/devices.test.ts` show:

- the database holds the hash and never the raw token
- pairing over data without an answer changes nothing
- "same account" keeps pulls and balances, and "other account" removes them (add each table with its ticket)
- 1,200 Echoes are cleared over several mutations, and another user's rows stay
- a stop after the first clearing step, followed by a second `pair`, leaves one device and no old inventory
- two `pair` calls that overlap leave one valid token
- user B cannot see or revoke user A's device

**Not included.** The Devices page (WEB) and the desktop's first upload (DESK).

## BACK-07 · Apply sync batches from the desktop

**Phase** 2 · **Size** L · **Needs** BACK-06, CORE-04

**Goal.** A paired desktop can send, lose a response, and retry, and each change still counts once.

**Do.**

- Add `POST /api/sync/diff` in `convex/http.ts` and the mutation in `convex/sync.ts`, following the [diff payload](../backend/sync.md#diff-payload).
- Check the token first and return 401. Then validate every change and return 400 with the first bad `index`. The mutation checks the token again before it writes.
- Reject more than 250 changes, an upsert without a record, a record whose ID differs from `id`, and any ownership field such as `userId`.
- Add `syncBatches`. Look up `(deviceId, batchId)` before writing, and store the result in the same transaction as the changes. Store successful results only.
- An upsert replaces the whole row, so an absent field becomes unknown. Removing a missing row counts as applied. Apply changes in order, because one batch may name an ID twice.
- Leave `index` out when the whole request is wrong. Accept an empty `changes` list with 200.
- When storing a batch, delete that device's rows older than seven days.
- Update `lastUsedAt`. After a revoke or replacement, delete that device's `syncBatches` rows in scheduled chunks.

**Done when.** Tests in `convex/sync.test.ts` show:

- **Retry:** the same batch sent twice gives the same response and one row, and does not change `updatedAt`.
- **Lost response:** batch 1, batch 1 again, then a newer edit in batch 2. The newer edit survives, also when batch 1 arrives once more after batch 2.
- **Swap:** two Resonators swap an Echo in one batch. Each item has its new owner, and no read shows one Echo slot held twice. The same test covers two identical weapons.
- **Partial failure:** a bad change at index 3 gives `index: 3` and writes nothing. The rest succeeds under a new `batchId`.
- **Unknowns:** a record without `locked` clears the stored value.
- **Tenants:** A and B hold the same instance IDs. A's upsert and remove leave B's rows unchanged, and a `userId` in the body is rejected.
- **Revocation:** a revoked token gets 401 for a new batch and for a repeated one.
- `account.ts` lists each item once after a retry.

## BACK-08 · Store Convene pulls and coverage

**Phase** 2 · **Size** L · **Needs** BACK-06, CORE-04

**Goal.** Overlapping history imports never duplicate a pull, and possible gaps are recorded per pool.

**Do.**

- Add `convenePulls` and `conveneCoverage` with their [indexes](../backend/sync.md#account-tables), and `POST /api/sync/pulls` following the [pulls payload](../backend/sync.md#pulls-payload). Limit a request to 250 pulls.
- Insert by `(userId, pullHash)` and leave an existing pull as it is. Return `inserted` and `existing`.
- Write coverage by the [import result table](../backend/sync.md#convene-history). Check for a gap before inserting, only when `lastImportAt` is new for the pool. The request may carry the desktop's own `gapEndsAt`. Keep the later of the two.
- For an equal `lastImportAt`, never go back from `complete` to `in_progress`. Otherwise a delayed first request would undo a finished import.
- Reject payloads that contain the game history URL, `player_id`, or any other unknown field.
- Add paginated `listPulls` per pool and `listCoverage` to `account.ts`. Add both tables to the clearing step and tests of BACK-06.

**Done when.** Tests in `convex/pulls.test.ts` show:

- two overlapping imports store each pull once, and all ten items of a ten-pull with one timestamp
- an import that starts after the newest stored pull sets `gapEndsAt`, and an overlapping one does not
- a three-request import checks for a gap once and ends as `complete`
- a retried or late first request changes neither `gapEndsAt` nor `complete`
- an empty import sets a gap only when the pool has stored pulls
- a failed import changes nothing while the stored outcome is `in_progress`
- pools stay independent, and an older `lastImportAt` is ignored
- users A and B can both store the same `pullHash`

**Not included.** Pity and guarantee, which SOLV calculates. Guarantee stays unknown until `banners` rows exist (BACK-12).

## BACK-09 · Measure a 3,000-Echo account on real Convex

**Phase** 2 · **Size** M · **Needs** BACK-07, BACK-08

**Goal.** Batch sizes rest on measurements from the real backend, because `convex-test` cannot show these limits.

**Do.**

- Add a script that builds a synthetic account: 3,000 Echoes with five substats, 300 weapons, 50 Resonators, and 5,000 pulls. Run it against the dev deployment with a test user. Refuse a production URL.
- Record `ctx.meta.getTransactionMetrics()` and the duration for a 250-change batch, the full first upload, and one 500-row clearing step.
- Record the bytes read when one Echo changes while a client is subscribed to all pages, for page sizes of 100, 250, and 500. Compare that with the plan's monthly database I/O. The free plan includes 1 GB.
- Confirm the one-range cost of delete and replace.
- Change the 250-change and 500-row limits only if the results support it. Update [the guide](../backend/sync.md#diff-payload) in the same pull request.

**Done when.**

- The pull request has a table with ranges, documents, bytes, and duration per operation, plus the deployment class.
- No operation uses more than half of any transaction limit, or its size was lowered.
- A page size is chosen and WEB is told.

## BACK-10 · Save browser imports with `applyImport`

**Phase** 4 · **Size** M · **Needs** BACK-06, BACK-09

**Goal.** A signed-in player without a desktop can save a reviewed import in one all-or-nothing step.

**Do.**

- Add the session mutation `convex/account.ts:applyImport`, following [Saving imports](../web/dashboard.md#browser-imports). It takes complete, merged records for the three kinds and reuses the validators from BACK-05.
- Refuse when a device is paired. Read `syncTokens` in the same mutation, so a pairing that happens at the same time conflicts instead of mixing two writers.
- Check the size and all records before writing. Start with 3,000 records in total and set the final number by measuring as in BACK-09. Export the constant so WEB can warn earlier.
- Read each of the user's three tables with one indexed query and compare in memory. Write only changed records. That costs one range per change instead of two.
- Treat every record as an upsert. Never delete an item that the import does not mention.
- Return separate error codes for a paired device, too many records, and an invalid record with its index.

**Done when.** Tests in `convex/import.test.ts` show:

- a repeated import writes nothing and keeps every `updatedAt`
- one invalid record leaves all three tables unchanged
- an import above the limit is refused before any write
- a paired desktop blocks the import, and revoking it allows the import
- unrelated items and unknown Forte levels stay as they were
- a swap that includes the displaced item leaves one owner per slot
- the same instance IDs under user B are not touched
- an import at the limit succeeds on the dev deployment, with metrics in the pull request

**Not included.** Matching, the review step, and local storage, which belong to WEB and CORE.

## BACK-11 · Store material balances

**Phase** 4 · **Size** S · **Needs** BACK-06

**Goal.** A player can enter, change, and clear balances by hand.

**Do.**

- Add the `materials` table, `account.ts:setMaterial`, and `account.ts:listMaterials`, following [Account tables](../backend/sync.md#account-tables). Clearing deletes the row. A stored `0` means "none owned" and differs from unknown.
- Accept whole numbers of zero or more. This mutation also works with a paired desktop, because the desktop never writes materials.
- Add the table to the clearing step and tests of BACK-06.

**Done when.** Tests cover set, change, zero, clear, a negative and a fractional number, and two users with the same `itemId`.

## BACK-12 · Ingest and serve guides, cycles, and banners

**Phase** 4 · **Size** M · **Needs** BACK-04, CORE-13

**Goal.** The dashboard and planner can read current cycles, attributed guides, and confirmed banners.

**Do.**

- Add `metaGuides`, `endgameCycles`, and `banners` with the [documented fields and indexes](../backend/game-data.md#convex-tables), and accept them in `POST /api/ingest/batch` with their unique keys.
- Limit `mode`, guide `source`, and both banner bases to the documented values.
- Add public queries to `gameData.ts`: guides by Resonator, active cycles, and banners by pool. Take the current time as an argument and check both time bounds of a cycle. Reading the clock inside a query would not update when a cycle ends.
- Return `source`, `patchVersion`, and `sourceUrl` where the table has them, so clients can credit the source and reject an old patch.
- Return past banners too. They are needed to judge old pulls.

**Done when.** Tests show:

- a refreshed guide replaces the row for the same Resonator and source, and another source keeps its own row
- a cycle is returned only between its start and end
- a repeated cycle or banner batch leaves one row per key
- a pool without a current banner returns no current row and invents nothing
- the CORE-13 sample rows pass
