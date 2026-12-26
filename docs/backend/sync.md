# Local state and Convex sync

[Project guide](../README.md) · PDF pages 5, 6, 8 to 10, 12, 19, and 20

**Confirmed.** Each login has one inventory writer. With a paired desktop, that desktop is the only writer of Echoes, weapons, and Resonators, and Convex holds a copy for the dashboard. Without one, the [browser import](../web/dashboard.md#browser-imports) is the writer. The first version has no reverse sync and no merging between devices.

## Local state

- Store accepted [observations](../desktop/scanner.md#frame-processing) and pending changes in SQLite through `rusqlite`. Write the record and queue entry together so a crash cannot separate them.
- Store the database as `wuwakit/state.db` in the platform's local data folder. On Windows that is Local, not Roaming.
- During scanning, batch changes with a proposed 500 ms debounce. Retry transient failures with exponential backoff. Acknowledge only successfully applied changes. Pause on invalid credentials.
- Keep the local UI responsive. The proposed runtime is Tokio with `reqwest` and rustls, bridged to GPUI. Redact logs before writing rolling diagnostics with `tracing`.
- Never infer a removal from an unvisited screen, an interrupted scan, or a partial import. Allow only explicit, authorized removals.

## Pairing and isolation

Web sign-in uses Better Auth through `@convex-dev/better-auth`. The proposed providers are Discord, Google, and GitHub. Web queries and mutations must derive account scope from the signed-in session.

A signed-in player creates a named device sync token. Convex stores its SHA-256 hash. The desktop stores the token via `keyring` in Windows Credential Manager, macOS Keychain, or Linux Secret Service. Resolve the bearer token to its user on every sync request. Ignore client-supplied ownership claims.

The [Devices page](../web/dashboard.md#views-and-behavior) shows the token once. The player pastes it into the desktop app. Revoking a device deletes its `syncTokens` row, and its next request gets a 401. After pairing, the desktop queues its whole local snapshot as upserts, plus all stored pulls and coverage. Local data stays usable before pairing and after revocation.

A login has at most one paired desktop. If Convex already holds data for the login, pairing asks the player to confirm that the desktop replaces the inventory, and whether it is the same game account. On yes, Convex removes the old token and the stored Echoes, weapons, and Resonators before it shows the new token. Pull history and material balances stay for the same game account. Otherwise Convex removes them too. A large account does not fit in one transaction, so Convex removes the old token first, clears the data in chunks, and stores the new token last. If that stops halfway, pairing again finishes it.

One login and one local database hold one game account. On a history import, the desktop compares a local hash of `player_id` and server with the first one it saw. On a mismatch it imports nothing and explains why. That hash is never synced.

**Confirmed.** Before the first public release, a player can delete their login and all synced data from the web app. The desktop keeps its local data.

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
| `POST /api/sync/pulls` | Upsert normalized history by user and `pullHash`, plus coverage per pool. See [pulls payload](#pulls-payload). | Replay overlapping imports without duplicating pulls. |
| `GET /api/manifest/latest` | Public. Return `version`, `manifestUrl`, `manifestHash`, `gameDataUrl`, and `gameDataHash` for the active [scanner manifest](game-data.md#scanner-manifest) and [game-data bundle](game-data.md#game-data-bundle). Leave out manifest fields that do not exist yet. Return 404 when no version is active. The browser reads the same fields through the public query `convex/gameData.ts:activeVersion`. | A patch can refresh recognition without a new desktop binary. |

### Diff payload

**Confirmed.** Field names follow WOS JSON.

```text
Request   { schemaVersion, patch, batchId, changes: [change] }
change    { kind: "echo" | "weapon" | "resonator", op: "upsert" | "remove",
            id, record? }
200       { batchId, applied: [id] }
400       { error, index? }  nothing in the batch was written
401       token invalid      the desktop pauses sync
```

- `id` is always a string: the `instanceId`, or the `resonatorId` in decimal for a Resonator.
- `index` names the bad change. Leave it out when the whole request is wrong, such as an unsupported `schemaVersion`. The desktop then pauses sync, shows the error, and rejects no items.
- An empty `changes` list returns 200, so the desktop can check a new token.
- Convex checks only that `patch` is a string. The clients check legal rolls.
- The desktop merges partial observations locally first. It keeps a time per screen group, so an older reading cannot overwrite a newer one.
- `record` is the whole merged record. It replaces the stored row. A field that is absent is unknown, also when the old row had a value.
- The desktop sends one batch at a time in queue order. It keeps a batch, with the same `batchId`, until it gets a 200 or 400. One writer in a fixed order needs no server-side time comparison.
- A repeated `batchId` from the same device returns the stored result and writes nothing.
- Changes from one local write, such as both items in a swap, stay in one batch.
- On a 400, the desktop sets aside the change at `index` and every change from the same local write. It shows them and sends the rest under a new `batchId`. A rejected change disappears when a later change for the same item is accepted. The desktop queues rejected changes again after an app update.
- Send at most 250 changes per batch. Measure a 3,000-Echo first upload before raising it.

Test a lost response, followed by a newer local edit, followed by a retry of the first batch. The newer edit must survive.

### Pulls payload

```text
Request   { schemaVersion, pulls: [pull], coverage: [coverage] }
200       { inserted, existing }
400       { error, list?, index? }   list is "pulls" or "coverage"
401       as above
```

`pull` and `coverage` follow the tables below. Send at most 250 pulls per request, oldest first, and the pool's coverage with its first request. The coverage for one pool gives the oldest pull of that pool in the whole import as `oldestPullAt`, and `lastImportOutcome` is `in_progress`. The last request repeats the coverage with the outcome `complete`. A single request sends `complete` at once. Convex checks for a gap only on the first request of an import, identified by a new `lastImportAt`, and stores the earliest `oldestPullAt` it has seen. Leave `oldestPullAt` out when the import has no pulls for the pool. A retry is safe because `pullHash` identifies each pull. Coverage with an older `lastImportAt` is ignored. With an equal one, `complete` never returns to `in_progress`. The desktop also sends its own `gapEndsAt`, because it may have found a gap before pairing. Convex keeps the later of the two.

## Account tables

The draft in `convex/schema.ts` adds `userId` to each row. Use [WOS fields](../core/account.md#proposed-records) for the item data.

| Table | Other fields | Proposed indexes and keys |
| --- | --- | --- |
| `syncTokens` | `tokenHash`, `deviceName`, `createdAt`, `lastUsedAt` | `by_token_hash(tokenHash)`, `by_user(userId)` |
| `syncBatches` | `deviceId` (the `syncTokens` row ID), `batchId`, stored result, `createdAt` | `by_device_batch(deviceId, batchId)`. Storing a new batch deletes rows older than seven days. |
| `echoes` | Echo record, `updatedAt` | `by_user_instance(userId, instanceId)` is the write key. `by_user_fingerprint(userId, fingerprint)` finds matches and is not unique. |
| `resonators` | Resonator record, `updatedAt` | `by_user_resonator(userId, resonatorId)` |
| `weapons` | Weapon record, `updatedAt` | `by_user_instance(userId, instanceId)` |
| `materials` | `itemId`, `quantity`, `updatedAt` | `by_user_item(userId, itemId)`. Written only by the session mutation `convex/account.ts:setMaterial`. Clearing a balance deletes the row. |
| `convenePulls` | Normalized pull with `timeOrdinal` | `by_user_pool(userId, cardPoolType, pulledAt, timeOrdinal)`, `by_user_hash(userId, pullHash)` |
| `conveneCoverage` | `cardPoolType`, optional `oldestPullAt`, `lastImportAt`, `lastImportOutcome`, optional `gapEndsAt` | `by_user_pool(userId, cardPoolType)` |

Test two users with identical inventory. Neither may read or overwrite the other's records.

## Convene history

This is an optional `wuwa-logs` design. The PDF describes a temporary authenticated URL and an unverified game endpoint. Confirm authorization, availability, and the current data contract before any live integration. Use fabricated logs for development.

1. Locate the install automatically or let the player choose it. The draft checks `Client/Saved/Logs/Client.log` and `KRSDKWebView/debug.log` after the player opens Convene History. Newer `Client.log` files are [XOR-obfuscated](https://github.com/hyjing/shenghen-wuwa-analysis). Decode them in memory.
2. Keep the latest matching history URL local. The thread names `aki-gm-resources-oversea.aki-game.net` and parameters `svr_id`, `player_id`, `record_id`, `resources_id`, and `lang`. Never log or sync them.
3. The proposed query target is `gmserver-api.aki-game2.net/gacha/record/query` with a JSON POST of `cardPoolId`, `cardPoolType` as a number, `languageCode`, `playerId`, `recordId`, and `serverId`. Working trackers query [types 1 to 13](https://github.com/hyjing/shenghen-wuwa-analysis). 10 and 11 are collaboration pools, and [12 and 13 are Reverb](https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/pull/51). Keep the list in patch data, not code. Each type returns [one response without pages](https://github.com/Ikram001/wuwa-pull-tracker-local). Check expiry and server region. The bundle maps each `svr_id` to a region and UTC offset. Handle missing or expired history without losing earlier records.
4. Normalize each result. `pullHash` covers the server region, raw server time string, pool type, resource ID, and position among pulls with the same time and pool, counted oldest first. A ten-pull shares one time, so the position separates its items. Store that position as `timeOrdinal` and the raw string beside the converted time. Preserve prior history as older records disappear upstream.
5. Calculate pity, 50/50 outcomes, and guarantee state by confirmed banner rules. The calculation is a pure function in `wuwa-solver`. The browser runs it through `wuwa-wasm`. The desktop only imports history and shows no pity in the first version. `wuwa-logs` only finds, fetches, and normalizes records. Guarantee is `true`, `false`, or `null` for unknown. It stays `null` until [`banners` rows](game-data.md#convex-tables) cover the pulls it depends on.
6. Write `conveneCoverage` per pool on every import, by the table below. Keep independent pools separate. If coverage is incomplete, report uncertainty to the [planner](../web/planner.md). Never infer a guarantee from missing pulls.

| Import result for one pool | Change to its coverage |
| --- | --- |
| Pulls found | Before inserting, compare the import's oldest pull with the newest stored one. If the import starts later, pulls may be missing: set `gapEndsAt` to the import's oldest pull. Otherwise keep `gapEndsAt`. |
| Successful but empty | Set `lastImportAt` and the outcome `complete`. If the pool has stored pulls, also set `gapEndsAt` to `lastImportAt`, because newer pulls may have expired unseen. |
| Failed | Set `lastImportAt` and the outcome `failed`. If the stored outcome is `in_progress`, change nothing. |

Calculate pity and guarantee only from pulls at or after `gapEndsAt`, or from the oldest stored pull when there is no gap.

| State | Pity | Guarantee |
| --- | --- | --- |
| The last import is `in_progress` | 0, as a lower bound, because a missing newer pull may be a 5-star | `null` |
| Otherwise, those pulls include a 5-star | Exact | By banner rules |
| Otherwise, they include no 5-star | Their count, as a lower bound | `null` |
