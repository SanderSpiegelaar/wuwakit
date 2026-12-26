# Local state and Convex sync

[Project guide](../README.md) · PDF pages 5, 6, 8 to 10, 12, 19, and 20

The desktop owns its local snapshot. Convex holds a user-scoped copy for the dashboard. The proposed API pushes desktop changes to the web. It leaves reverse sync and conflicts between devices open.

## Local state

- Store accepted [observations](../desktop/scanner.md#frame-processing) and pending changes in SQLite through `rusqlite`. Write the record and queue entry together so a crash cannot separate them.
- Use the platform's application data directory. The PDF gives `~/.local/share/wuwa-optimizer/state.db` as a Linux example. The production path is open.
- During scanning, batch changes with a proposed 500 ms debounce. Retry transient failures with exponential backoff. Acknowledge only successfully applied changes. Pause on invalid credentials.
- Keep the local UI responsive. The proposed runtime is Tokio with `reqwest` and rustls, bridged to GPUI. Redact logs before writing rolling diagnostics with `tracing`.
- Never infer a removal from an unvisited screen, an interrupted scan, or a partial import. Allow only explicit, authorized removals.

## Pairing and isolation

Web sign-in uses Better Auth through `@convex-dev/better-auth`. The proposed providers are Discord, Google, and GitHub. Web queries and mutations must derive account scope from the signed-in session.

A signed-in player creates a named device sync token. Convex stores its SHA-256 hash. The desktop stores the token via `keyring` in Windows Credential Manager, macOS Keychain, or Linux Secret Service. Resolve the bearer token to its user on every sync request. Ignore client-supplied ownership claims.

| Data | Allowed destination |
| --- | --- |
| Device token | OS credential store and authenticated Convex sync request |
| Game history URL and temporary parameters | Local import operation and intended game service only |
| Provider key | [Local planner storage and selected provider](../web/planner.md#key-boundary) |
| Account changes | Local database and authorized user's Convex records |
| Raw frames, game logs, and OCR debug crops | Local processing. Exclude from automatic uploads. |

## HTTP contract

`convex/http.ts` handles requests. `convex/sync.ts` applies validated mutations. Both POST routes use `Authorization: Bearer <token>`.

| Route | Behavior | Check |
| --- | --- | --- |
| `POST /api/sync/diff` | Apply batched additions, updates, and explicit removals for Echoes, Resonators, and weapons in one mutation per batch. | Retry after a lost response. Verify one logical change. Reject an invalid batch without partial writes. |
| `POST /api/sync/pulls` | Upsert normalized history by user and `pullHash`. | Replay overlapping pages without duplicating pulls. |
| `GET /api/manifest/latest` | Return the active [scanner manifest](game-data.md#scanner-manifest) and template location. | A patch can refresh recognition without a new desktop binary. |

## Account tables

The draft in `convex/schema.ts` adds `userId` to each row. Use [WOS fields](../core/account.md#proposed-records) for the item data.

| Table | Other fields | Proposed indexes and keys |
| --- | --- | --- |
| `syncTokens` | `tokenHash`, `deviceName`, `lastUsedAt` | `by_token_hash(tokenHash)` |
| `echoes` | Echo record, `updatedAt` | `by_user(userId)`, `by_user_fingerprint(userId, fingerprint)` |
| `resonators` | Resonator record, `updatedAt` | `by_user_resonator(userId, resonatorId)` |
| `weapons` | Weapon record, `updatedAt` | `by_user(userId)`. Match instances within that user. |
| `convenePulls` | Normalized pull | `by_user_pool(userId, cardPoolType, pulledAt)`, `by_user_hash(userId, pullHash)` |

**Open.** Resolve [Echo identity](../core/account.md#identity-and-updates), stale write ordering, multiple game accounts per login, device revocation, and conflicts with browser imports. Test two users with identical inventory. Neither may read or overwrite the other's records.

## Convene history

This is an optional `wuwa-logs` design. The PDF describes a temporary authenticated URL and an unverified game endpoint. Confirm authorization, availability, and the current data contract before any live integration. Use fabricated logs for development.

1. Locate the install automatically or let the player choose it. The draft checks `Client/Saved/Logs/Client.log` and `KRSDKWebView/debug.log` after the player opens Convene History.
2. Keep the latest matching history URL local. The thread names `aki-gm-resources-oversea.aki-game.net` and parameters `svr_id`, `player_id`, `record_id`, and `resources_id`. Never log or sync them.
3. The proposed query target is `gmserver-api.aki-game2.net/gacha/record/query` for `cardPoolType` 1 through 7. Check the actual pool mapping, pagination, expiry, and server region. Handle missing or expired history without losing earlier records.
4. Normalize each result. The proposed `pullHash` covers timestamp, pool type, resource ID, and index. Define a stable tie-breaker for same-time pulls that survives page shifts. Preserve prior history as older records disappear upstream.
5. Calculate pity, 50/50 outcomes, and guarantee state locally by confirmed banner rules. Keep independent pools separate. If coverage is incomplete, report uncertainty to the [planner](../web/planner.md). Never infer a guarantee from missing pulls.
