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

Web sign-in uses Better Auth through `@convex-dev/better-auth`. The providers are Discord and Google. Better Auth clears their access, refresh and ID tokens on account create and update, so sign-in discards them; rows created before that hook keep their tokens until the next update or account deletion. Web queries and mutations must derive account scope from the signed-in session.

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
- A `batchId` is at most 1,024 bytes.
- Changes from one local write, such as both items in a swap, stay in one batch.
- On a 400, the desktop sets aside the change at `index` and every change from the same local write. It shows them and sends the rest under a new `batchId`. A rejected change disappears when a later change for the same item is accepted. The desktop queues rejected changes again after an app update.
- Send at most 250 changes per batch. Measure a 3,000-Echo first upload before raising it.

Test a lost response, followed by a newer local edit, followed by a retry of the first batch. The newer edit must survive.

### BACK-09 measurements

Measured on 27 December 2026 on the dev deployment `hearty-robin-567`, class `s16`. The whole run used 17 MB of database I/O.

- **Batch limits stay at 250 changes and 500 cleared rows.** The largest share of any transaction limit is 13% (ranges).
- **Web pages hold 100 Echoes.** One changed Echo then reads 56 KB again, against 282 KB for pages of 500. Loading all 3,000 Echoes reads 1.7 MB at every page size.
- **Replacing a row costs one extra range, and deleting costs one.**

| Operation | Ranges | Docs read | Docs written | Bytes read | Bytes written | Wall ms |
| --- | --- | --- | --- | --- | --- | --- |
| First 250 Echoes | 256/4096 (6.25%) | 2/32000 (0.01%) | 252/16000 (1.57%) | 370/16777216 (0.00%) | 150638/16777216 (0.90%) | 915.0 |
| Replace 250 Echoes | 506/4096 (12.35%) | 502/32000 (1.57%) | 252/16000 (1.57%) | 281910/16777216 (1.68%) | 150641/16777216 (0.90%) | 908.0 |
| First upload, peak | 256/4096 (6.25%) | 4/32000 (0.01%) | 252/16000 (1.57%) | 796/16777216 (0.00%) | 150641/16777216 (0.90%) | 915.0 |
| First upload, total | 8518 | 70 | 8400 | 14286 | 3658392 | 23783.0 |
| Clear 500 Echoes | 528/4096 (12.89%) | 1000/32000 (3.13%) | 500/16000 (3.13%) | 563000/16777216 (3.36%) | 0/16777216 (0.00%) | 344.0 |
| Edit one Echo | 8/4096 (0.20%) | 4/32000 (0.01%) | 3/16000 (0.02%) | 1536/16777216 (0.01%) | 989/16777216 (0.01%) | 33.0 |
| Refresh 100 (0.00563% of 1 GB) | 27/4096 (0.66%) | 100/32000 (0.31%) | 0/16000 (0.00%) | 56300/16777216 (0.34%) | 0/16777216 (0.00%) | 787.4 |
| Refresh 250 (0.01408% of 1 GB) | 27/4096 (0.66%) | 250/32000 (0.78%) | 0/16000 (0.00%) | 140750/16777216 (0.84%) | 0/16777216 (0.00%) | 818.0 |
| Refresh 500 (0.02815% of 1 GB) | 27/4096 (0.66%) | 500/32000 (1.56%) | 0/16000 (0.00%) | 281500/16777216 (1.68%) | 0/16777216 (0.00%) | 855.3 |

From the repository root with the Convex CLI signed in, run one copy at a time.

```sh
bun --no-env-file x convex dev --once --env-file scripts/back09.target
bun --no-env-file scripts/measure-sync.mjs hearty-robin-567
```

The internal runner accepts only `!BACK-09-SYNTHETIC-ONLY!`. It clears that account before and after the run. Rerun after interruption. A non-digest device marker lets the real sync mutations resolve only that account after an ownership check. No bearer token hashes to that marker. The internal list and clearing functions share the code that runs after sign-in. Session lookup is excluded.

The first upload comprises 14 inventory batches (3,000 five-substat Echoes, 300 weapons and 50 Resonators) and 20 batches of 250 pulls. Each counter shows usage, the backend limit and percentage. Peaks are per column. Totals span transactions and have no single transaction limit. Wall time includes the action’s mutation round trip, or CLI startup through live delivery for the edit’s refresh. It cannot establish the one-second user-code budget. Compare replace with insert and subtract the two indexed reads (device and Echoes) from the clearing step to check ranges per write.

All three sizes watch the same bag through CLI subscriptions before one existing Echo changes. Refresh percentages use the free plan’s monthly 1 GB. Budget about 120 MB including crash recovery, allowing 2 KB per row for five passes over 8,350 rows (upload and two reads per clearing), 9,000 initial page reads and headroom for receipts, replacements and refreshes. The running total sums reported database bytes, excluding any retries or failed transactions whose counters never returned.

### Browser imports

`account.applyImport` takes three arrays of reviewed, merged WOS records (`echoes`, `weapons`, `resonators`). It returns the number of rows written, including displaced items. A replay returns zero. An omitted item keeps its data unless another item claims its position, in which case its owner and slot become unknown.

The mutation throws a `ConvexError` with `data.code` set to `DEVICE_PAIRED`, `TOO_MANY_RECORDS` or `INVALID_RECORD`. The last includes `table`, zero-based `index` in that array and WOS `reason`.

Send at most 500 records per call (`IMPORT_LIMIT`, all three arrays together). Split a larger import into parts and send them one after another. Each part is one transaction, so a failed part leaves earlier parts saved. Send all parts again to finish: records that are already saved write nothing.

The limit is half of the largest import that passed on the dev backend (class s16, 27 December 2026). An import of 1,500 Echoes and one of 3,000 exceeded the one-second limit for a mutation. The runs replaced Echoes in a full account of 3,000 Echoes and exclude session lookup. The command above unpairs the synthetic device after the edit and measures one import of `IMPORT_LIMIT` Echoes.

| Operation | Ranges | Docs read | Docs written | Bytes read | Bytes written | Wall ms |
| --- | --- | --- | --- | --- | --- | --- |
| Import 250 Echoes | 280/4096 (6.84%) | 3600/32000 (11.25%) | 250/16000 (1.56%) | 1918600/16777216 (11.44%) | 140750/16777216 (0.84%) | 975.0 |
| Import 500 Echoes | 530/4096 (12.94%) | 3850/32000 (12.03%) | 500/16000 (3.13%) | 2059350/16777216 (12.27%) | 281500/16777216 (1.68%) | 1121.0 |
| Import 1000 Echoes | 1030/4096 (25.15%) | 4350/32000 (13.59%) | 1000/16000 (6.25%) | 2340850/16777216 (13.95%) | 563000/16777216 (3.36%) | 1723.0 |

### Pulls payload

```text
Request   { schemaVersion, pulls: [pull], coverage: [coverage] }
200       { inserted, existing }
400       { error, list?, index? }   list is "pulls" or "coverage"
401       as above
```

`pull` and `coverage` follow the tables below. Send at most 250 pulls per request, oldest first within each pool, and the pool's coverage with its first request. Convex rejects pulls in another order, more than 256 coverage rows, and text fields over 1,024 UTF-16 code units. The coverage for one pool gives the oldest pull of that pool in the whole import as `oldestPullAt`, and `lastImportOutcome` is `in_progress`. The last request repeats the coverage with the outcome `complete`. A single request sends `complete` at once. Convex checks for a gap only on the first request of an import, identified by a new `lastImportAt`, and stores the earliest `oldestPullAt` it has seen. Leave `oldestPullAt` out when the import has no pulls for the pool. A retry is safe because `pullHash` identifies each pull. Coverage with an older `lastImportAt` is ignored. With an equal one, `complete` never changes to another outcome. The desktop also sends its own `gapEndsAt`, because it may have found a gap before pairing. Convex keeps the later of the two.

## Account tables

The draft in `convex/schema.ts` adds `userId` to each row. Use [WOS fields](../core/account.md#proposed-records) for the item data.

| Table | Other fields | Proposed indexes and keys |
| --- | --- | --- |
| `syncTokens` | `tokenHash`, `deviceName`, `createdAt`, `lastUsedAt` | `by_token_hash(tokenHash)`, `by_user(userId)` |
| `syncBatches` | `deviceId` (the `syncTokens` row ID), `batchId`, stored result, `createdAt` | `by_device_batch(deviceId, batchId)`. Storing a new batch deletes the device's rows older than seven days. A daily job deletes every row older than 30 days. |
| `echoes` | Echo record, `updatedAt` | `by_user_instance(userId, instanceId)` is the write key. `by_user_fingerprint(userId, fingerprint)` finds matches and is not unique. |
| `resonators` | Resonator record, `updatedAt` | `by_user_resonator(userId, resonatorId)` |
| `weapons` | Weapon record, `updatedAt` | `by_user_instance(userId, instanceId)` |
| `materials` | `itemId`, `quantity`, `updatedAt` | `by_user_item(userId, itemId)`. Written only by the session mutation `convex/account.ts:setMaterial`. Clearing a balance deletes the row. |
| `convenePulls` | Normalized pull with `timeOrdinal` | `by_user_pool(userId, cardPoolType, pulledAt, timeOrdinal)`, `by_user_hash(userId, pullHash)` |
| `conveneCoverage` | `cardPoolType`, optional `oldestPullAt`, `lastImportAt`, `lastImportOutcome`, optional `gapEndsAt` | `by_user_pool(userId, cardPoolType)` |

Test two users with identical inventory. Neither may read or overwrite the other's records.

## Convene history

This is an optional `wuwa-logs` design. The PDF describes a temporary authenticated URL and an unverified game endpoint. Use fabricated logs for development, such as [the fixtures](../../crates/wuwa-logs/tests/fixtures/README.md).

**Not confirmed yet.** On 26 December 2026 the [contract check](#contract-check) compared this design with the source code of public trackers. The owner accepted [the terms](#kuros-terms) that day. The owner's live query is still open. Do not build a live integration before it is done.

1. Locate the install automatically or let the player choose it. After the player opens Convene History, check `Client/Saved/Logs/Client.log` first, then `Client/Binaries/Win64/ThirdParty/KrPcSdk_Global/KRSDKRes/KRSDKWebView/debug.log`. `Client.log` is XOR-obfuscated: an odd stored byte uses `0xA5`, an even one `0xEF`. Decode it in memory, and accept plain text too.
2. Keep the latest matching history URL local. It has the form `https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html#/record?...`. The parameters `svr_id`, `player_id`, `record_id`, `resources_id`, and `lang` come after the `#`. Never log or sync them.
3. The proposed query target is `https://gmserver-api.aki-game2.net/gacha/record/query` with a JSON POST of `cardPoolId` (from `resources_id`), `cardPoolType` as a number, `languageCode`, `playerId`, `recordId`, and `serverId`. Pool types are 1 to 6 and 8 to 13. 10 and 11 are collaboration pools, and 12 and 13 are Reverb. Keep the list in patch data, not code. Each type returns one response without pages. Any `code` other than 0 is a failure, and an expired URL cannot be told apart by `code` alone yet. Check expiry and server region. The bundle maps each `svr_id` to a region and UTC offset. Handle missing or expired history without losing earlier records.
4. Normalize each result. `pullHash` is the lowercase SHA-256 hex of the server region, raw server time string, pool type, resource ID, and position among pulls with the same time and pool, counted oldest first. Trackers report that the server sends the newest pull first, so reverse the list before counting. A ten-pull shares one time, so the position separates its items. Store that position as `timeOrdinal` and the raw string beside the converted time. Preserve prior history as older records disappear upstream.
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

### Contract check

Checked on 26 December 2026 by reading source code. No request was sent to the history service. "Two or more" means that at least two trackers agree. Trackers also read each other's code, so agreement is weaker than a live query.

| Part | Finding | Evidence | Live query |
| --- | --- | --- | --- |
| Log files | `Client.log` and the WebView `debug.log`, at the paths in step 1 | Two or more: [Shenghen][sh-log], [Tethys][te-log], [WuWa Tracker][wt-log] | Which of them holds the URL. In November 2026 the game [replaced its WebView program][gt-93], and no tracker says whether it still writes `debug.log`. |
| Obfuscation | XOR per stored byte, as in step 1 | Two or more: [GoneTone][gt-log], [Tethys][te-xor], [Convene Export][ce-xor] | Confirm |
| Logging turned off | `Global=off` or `Global=none` under `[Core.Log]` in the game's `Engine.ini` stops the log | One: [WuWa Tracker][wt-ini] | Not tested |
| URL | Host, path, and parameters as in step 2. It also has `gacha_id`, `gacha_type`, `svr_area`, and `platform`. | Two or more: [GoneTone][gt-url], [WuWa Tracker][wt-article] | Confirm the names |
| Endpoint and request | As in step 3 | Two or more: [GoneTone][gt-req], [Solaris][so-api], [Convene Export][ce-req] | Confirm |
| Type of `cardPoolType` in the request | A number. [One tracker][ik-type] says a string gives a 404, but [Tethys][te-req] sends a string. | Number: two or more | Send a number |
| Pool types | 1 to 6 and 8 to 13. [Shenghen][sh-req] and [Convene Export][ce-pools] also ask for 7. | Two or more: [GoneTone][gt-pools], [Tethys][te-pools] | Not tested. The query covers one pool. |
| Response | `code`, `message`, and `data`. Each pull has `cardPoolType`, `resourceId`, `qualityLevel`, `resourceType`, `name`, `count`, and `time`. | Two or more: [GoneTone][gt-res], [Solaris][so-api] | Confirm names and types |
| Order | Newest first | Two or more: [GoneTone][gt-res], [Tethys][te-order], [Convene Export][ce-order] | Confirm |
| Order inside a ten-pull | Trackers assume that it is also reversed | No proof | Open. All ten times are equal. |
| Time format | `YYYY-MM-DD HH:mm:ss` without a time zone | Two or more: [GoneTone][gt-res], [Tethys][te-time] | Confirm |
| Time zone | Trackers disagree. [GoneTone][gt-zone] uses UTC+8 for every server. [Convene Export][ce-zone] starts at UTC+8 and lets the player change it. | Unknown | Open. Compare a fresh pull with the clock. |
| Meaning of `svr_id` | This guide expects one value per region. [GoneTone][gt-req] says that it differs per account. | Unknown | Open |
| Pages and history | One response without pages. The game shows about six months, and new pulls can take 30 minutes to appear. | Pages, two or more: [GoneTone][gt-res], [Ikram001][ik-sync]. Limits, one: [WuWa Tracker][wt-article] | Not tested |
| Expired URL | `code` -1, a Chinese `message`, and an empty `data` list. The source is not sure that this only means expiry. | One: [GoneTone][gt-err]. Others treat every `code` other than 0 as expired. | HTTP status, `code`, and `data` |
| Request rate | Trackers wait 0.6 or 1 second between pools. [Solaris][so-api] handles HTTP 429. | Two or more: [GoneTone][gt-rate], [Convene Export][ce-rate] | Not tested |

### Pool rules and servers

Checked on 27 December 2026. The values are in `scripts/ingest/content/convene.json`. Every confirmed pool guarantees a 4-star within 10 pulls. The 5-star limit is 80, except 50 for the Novice pool (type 5). Type 7 has unknown guarantees and no confirmed caps.

| Type | Pool | 5-star result | Evidence |
| --- | --- | --- | --- |
| 1 | Featured Resonator | 50/50, then featured | Owner's in-game screenshot, [official notice][rules] |
| 2 | Featured Weapon | Always featured | Owner's in-game screenshot |
| 3, 5 | Standard Resonator, Novice | No featured item | [Official notice][rules] |
| 4, 6 | Standard Weapon, Beginner's Choice | Always the chosen target | [Official notice][rules] |
| 7 | Giveback Custom | Unknown. Two trackers ask for it, one says it does not exist. | [Convene Export][ce-pools] |
| 8, 9 | New Voyage | Resonator 50/50, weapon always the target | Game8: [Resonator][nv-r], [weapon][nv-w] |
| 10 | Collab Resonator | 50/50, then featured | [Game8][collab-r]. The official notice only refers to the in-game page. |
| 11 | Collab Weapon | Always featured | [Official notice][collab-w] |
| 12 | Reverb Resonator | 50/50, then the chosen target | [Official notice][reverb-r] |
| 13 | Reverb Weapon | Always the chosen target | [Official notice][reverb-w] |

The pity count of a collab is shared only inside that collab. A later collab may start again at 0. Bundle data does not hold this yet.

The standard 5-stars are the five Resonators and five Winter Brume weapons from launch, plus five Synth Armament weapons since [version 3.0][v3]. The IDs match the Standard Weapon and Beginner's Choice pools in the game data.

Servers use fixed offsets [without daylight saving][reset]: America UTC-5, Europe UTC+1, and Asia, HMT and SEA UTC+8. Three projects agree on the server IDs, such as [kuro.py][kuro-ids]. This is the offset of the server clock. Which clock the history response uses is still open, as in the table above.

[rules]: https://wutheringwaves.kurogames.com/en/main/news/detail/758
[nv-r]: https://game8.co/games/Wuthering-Waves/archives/599228
[nv-w]: https://game8.co/games/Wuthering-Waves/archives/599253
[collab-r]: https://game8.co/games/Wuthering-Waves/archives/603089
[collab-w]: https://wutheringwaves.kurogames.com/en/main/news/detail/4860
[reverb-r]: https://wutheringwaves.kurogames.com/en/main/news/detail/5065
[reverb-w]: https://wutheringwaves.kurogames.com/en/main/news/detail/5076
[v3]: https://wutheringwaves.kurogames.com/en/main/news/detail/3800
[reset]: https://resetclock.org/wuthering-waves/daily-reset
[kuro-ids]: https://github.com/Wuthery/kuro.py/blob/main/kuro/types.py

### Kuro's terms

Read on 26 December 2026: the [Terms of Use][tos], effective 29 September 2025, and the [Privacy Policy][privacy], effective 6 March 2026. The text never mentions the history URL, log files, or pull trackers. The owner read this summary and accepted the use and its risk on 26 December 2026.

| Reading | Clause |
| --- | --- |
| Allows | 3(1): a "limited license to access and use the Services for non-commercial use and solely in compliance with the Terms". |
| Allows | Privacy Policy, Right to data portability: "You have the right to request a copy of certain personal information we process about you." It names no way to do that through the history service. |
| Forbids | 3(4): "Your use of the KURO GAMES Content for any purpose not expressly permitted by the Terms is strictly prohibited." Clause 2 counts "any and all data and content provided in and through the Services" as that content. |
| Forbids | 8(2)(e): "Use and spreading of, or assistance in the dissemination of unauthorized third-party programs such as cheating programs or other malicious game programs on the game's official servers or Test Servers". |
| Forbids | 8(2)(f): "avoiding, bypassing, deleting or disabling the technical measures we take in game test packages and official packages in any form". |
| Leaves open | Whether a read-only pull tracker is an "unauthorized third-party program" under 8(2)(e), and whether decoding `Client.log` bypasses a "technical measure" under 8(2)(f). |
| Leaves open | Clause 13 defines a cheat by "an unfair competitive advantage". It also says that Kuro may collect information about "any unauthorized program". |

Under 8(3), Kuro may suspend or end an account at its own discretion and without notice.

[tos]: https://wutheringwaves.kurogames.com/p/language_en/terms_of_service.html
[privacy]: https://wutheringwaves.kurogames.com/p/language_en/privacy_policy.html
[gt-93]: https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/pull/93
[gt-log]: https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/blob/2aececac90df293ea3f71c46421bc245b33582a2/lib/services/client_log_credential.dart#L7-L20
[gt-url]: https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/blob/2aececac90df293ea3f71c46421bc245b33582a2/test/services/client_log_credential_test.dart#L52-L58
[gt-req]: https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/blob/2aececac90df293ea3f71c46421bc245b33582a2/docs/%E9%B3%B4%E6%BD%AE%E7%9B%B8%E9%97%9C%E8%B3%87%E6%96%99.md?plain=1#L45-L71
[gt-res]: https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/blob/2aececac90df293ea3f71c46421bc245b33582a2/docs/%E9%B3%B4%E6%BD%AE%E7%9B%B8%E9%97%9C%E8%B3%87%E6%96%99.md?plain=1#L73-L155
[gt-err]: https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/blob/2aececac90df293ea3f71c46421bc245b33582a2/docs/%E9%B3%B4%E6%BD%AE%E7%9B%B8%E9%97%9C%E8%B3%87%E6%96%99.md?plain=1#L157-L172
[gt-pools]: https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/blob/2aececac90df293ea3f71c46421bc245b33582a2/docs/%E9%B3%B4%E6%BD%AE%E7%9B%B8%E9%97%9C%E8%B3%87%E6%96%99.md?plain=1#L176-L197
[gt-zone]: https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/blob/2aececac90df293ea3f71c46421bc245b33582a2/lib/models/gacha_record.dart#L3-L8
[gt-rate]: https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/blob/2aececac90df293ea3f71c46421bc245b33582a2/lib/services/gacha_fetcher.dart#L36-L43
[te-log]: https://github.com/joaojsrbr/Tethys/blob/44e40284738fba7200a4395e7dd28f4b8c622fcd/crates/tethys-sync/src/convene.rs#L247-L248
[te-xor]: https://github.com/joaojsrbr/Tethys/blob/44e40284738fba7200a4395e7dd28f4b8c622fcd/crates/tethys-sync/src/convene.rs#L179-L182
[te-pools]: https://github.com/joaojsrbr/Tethys/blob/44e40284738fba7200a4395e7dd28f4b8c622fcd/crates/tethys-sync/src/convene.rs#L393-L407
[te-time]: https://github.com/joaojsrbr/Tethys/blob/44e40284738fba7200a4395e7dd28f4b8c622fcd/crates/tethys-sync/src/convene.rs#L501-L502
[te-req]: https://github.com/joaojsrbr/Tethys/blob/44e40284738fba7200a4395e7dd28f4b8c622fcd/crates/tethys-sync/src/convene.rs#L625-L633
[te-order]: https://github.com/joaojsrbr/Tethys/blob/44e40284738fba7200a4395e7dd28f4b8c622fcd/docs/CONVENE.md?plain=1#L67
[ce-xor]: https://github.com/cuo-ren/Wuthering-Waves-Convene-Export/blob/72ad35e45ca330db0734b56a8beb625541e04088/src/Data.cpp#L799-L838
[ce-req]: https://github.com/cuo-ren/Wuthering-Waves-Convene-Export/blob/72ad35e45ca330db0734b56a8beb625541e04088/src/Data.cpp#L930-L962
[ce-order]: https://github.com/cuo-ren/Wuthering-Waves-Convene-Export/blob/72ad35e45ca330db0734b56a8beb625541e04088/src/Data.cpp#L730-L731
[ce-rate]: https://github.com/cuo-ren/Wuthering-Waves-Convene-Export/blob/72ad35e45ca330db0734b56a8beb625541e04088/src/Data.cpp#L776-L777
[ce-zone]: https://github.com/cuo-ren/Wuthering-Waves-Convene-Export/blob/72ad35e45ca330db0734b56a8beb625541e04088/src/Data.cpp#L1014-L1015
[ce-pools]: https://github.com/cuo-ren/Wuthering-Waves-Convene-Export/blob/72ad35e45ca330db0734b56a8beb625541e04088/GachaType.json#L40-L44
[so-api]: https://github.com/Kirara02/solaris-record/blob/fc82b2879f3b59e1eb9671c46de03f33a7fd30e5/lib/src/features/import/domain/convene_api.dart#L18-L91
[sh-log]: https://github.com/hyjing/shenghen-wuwa-analysis/blob/67a24f7eff27911d868c7e75c5ccde73e144d14b/public/shenghen-extractor.ps1#L111
[sh-req]: https://github.com/hyjing/shenghen-wuwa-analysis/blob/67a24f7eff27911d868c7e75c5ccde73e144d14b/public/shenghen-extractor.ps1#L129-L132
[wt-log]: https://github.com/wuwatracker/wuwatracker/blob/ea1e9318160bb0a8c23641f38ef7de81fbf8be7d/import.ps1#L106-L107
[wt-ini]: https://github.com/wuwatracker/wuwatracker/blob/ea1e9318160bb0a8c23641f38ef7de81fbf8be7d/import.ps1#L110-L114
[wt-article]: https://wuwatracker.com/articles/how-to-fix-wuthering-waves-pull-history-issues
[ik-sync]: https://github.com/Ikram001/wuwa-pull-tracker-local/blob/94521232bffef3b412a6631f8d1da060d4ba12fe/server/src/routes/sync.ts#L14-L15
[ik-type]: https://github.com/Ikram001/wuwa-pull-tracker-local/blob/94521232bffef3b412a6631f8d1da060d4ba12fe/server/src/routes/sync.ts#L121-L124
