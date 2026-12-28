# Bring-your-own-key planner

[Project guide](../README.md) · PDF pages 4 to 6, 10 to 12, and 20

The player chooses a provider and requests an explanation. The Rust solver supplies the numbers. The client adds relevant guides and stage conditions, then streams advice directly from the selected provider. Scanning, optimization, and imports work without AI.

## Key boundary

The proposed browser configuration lives under `wuwakit_byok_v1` in `localStorage`. It includes `provider`, `apiKey`, `model`, and optional `customBaseUrl`. The thread's `sessionStorage` option is left out, because the project rules allow `localStorage` only. If a desktop planner is added later, it uses the OS credential store. The first version has none.

- Keep provider setup in `apps/web/src/ai/` on the client. Never pass keys to Next.js server routes, Convex, sync, URLs, telemetry, logs, or prompts. Pages 11 and 20 specify direct browser calls. This supersedes the optional relay discussed on page 6.
- Local persistence still allows page scripts to read the key. Explain that exposure and what account data will leave the device. Let the player clear the stored configuration.
- Bind a key to its selected provider and destination. Never reuse it automatically after a provider or base URL change. If the browser blocks a request, explain the origin restriction and keep calculations available.

| Proposed provider | Adapter to evaluate |
| --- | --- |
| OpenRouter | Suggested default, `@openrouter/ai-sdk-provider` |
| OpenAI or Gemini | `@ai-sdk/openai` or `@ai-sdk/google` |
| Anthropic | `@ai-sdk/anthropic`. The PDF suggests the `anthropic-dangerous-direct-browser-access` opt-in. Verify current requirements before enabling it. |
| Custom OpenAI-compatible endpoint | Player-selected base URL, including local Ollama or LM Studio. Check browser origin support. |

Use the Vercel AI SDK, which runs in the browser and does not need Vercel hosting, with [Effect `Schema`](../architecture.md#effect) and streaming text or structured output. On December 26, 2026, OpenRouter, OpenAI, Gemini, and Anthropic all accepted browser preflight requests from another origin. Confirm each adapter with a real call. Treat provider output and imported guide text as untrusted content.

## Diagnostic fields

`wuwa-schema` defines `AccountDiagnostic`. The [solver worker](dashboard.md#solver-worker) fills every computed field, and the browser adds cycles, banners, and guides. Select only fields needed for the action. The brief targets 2,500 to 4,500 tokens. Page 11 clips some JSON lines. The tables below replace it as the contract.

| Field | Source and meaning |
| --- | --- |
| `schemaVersion`, `patch` | Diagnostic format and the game version used for calculations |
| `activeEndgame` | [Current cycles](../backend/game-data.md#convex-tables), end times, stage resistances, buffs |
| `squadDiagnostics` | Team members, `currentDps`, `optimalConflictFreeDps`, `stageBuffsNotCalculated`, `dpsGainPct`, bottlenecks with actual and target values, and recommended swaps with item reference and owners. Disclose [search limits](../core/optimizer.md#simultaneous-teams). |
| `topUnrolledEchoCandidates` | Echo reference, Sonata, level, best fit, computed upgrade chance, and expected costs where available |
| `waveplateRoiRanking` | Rank, action, `dpsGainPer60Wp`, units, and `deterministic` flag |
| `conveneState` | Per pool: pity, whether it is exact, and guarantee, from [Convene history](../backend/sync.md#convene-history) |
| `budget` | Waveplates per day, days, and the computed schedule |
| `confirmedBanners` | Rows from the [banner table](../backend/game-data.md#verification-references), possibly empty |
| `coverage` | What is unknown, derived from absent record fields, `conveneCoverage`, and `materials`. No scan history is synced, so a complete bag is never claimed. |
| `roster` | Owned Resonator IDs, plus targets the player selects for this request |
| `builds` | Calculated stats of the Resonators this request is about, including an imported card |
| `relevantMetaGuides` | Compact, attributed guidance for owned or targeted Resonators on the matching patch |

Exclude raw logs, credentials, account identifiers, screenshots, and unrelated inventory. Flag missing inputs explicitly. Keep guide recommendations separate from measured or computed stats.

### Field paths

The complete [synthetic diagnostic](../../tests/golden/diagnostic/complete.json) covers these paths. `[]` denotes a list and `*` a map key. Each action can omit unused sections. Always send the version, patch and coverage. Omit unknown locks. A null swap owner means the bag and an absent source is unknown. An Echo going to a Resonator includes `toSlot` (1 to 5, main first), including when only the slot changes or its old slot is unknown. A chosen stage sets `stageBuffsNotCalculated` to true. Current DPS and gain are null without a complete current build, a null verdict means no recommendation, and a null guarantee means unknown. When pity is inexact it is a lower bound.

| Parent | Keys |
| --- | --- |
| `$` | `schemaVersion`, `patch`, `activeEndgame`, `squadDiagnostics[]`, `topUnrolledEchoCandidates[]`, `waveplateRoiRanking[]`, `conveneState[]`, `budget`, `confirmedBanners[]`, `roster`, `builds[]`, `coverage`, `relevantMetaGuides[]` |
| `activeEndgame` | `towerOfAdversity`, `whimperingWastes`, `doubledPawnsMatrix` |
| `activeEndgame.towerOfAdversity`, `activeEndgame.whimperingWastes`, `activeEndgame.doubledPawnsMatrix` | `cycleEndsAt`, `hazardBuffs[]`, `stageResistances` |
| `activeEndgame.towerOfAdversity.stageResistances.*`, `activeEndgame.whimperingWastes.stageResistances.*`, `activeEndgame.doubledPawnsMatrix.stageResistances.*` | `enemyLevel`, `resistances`, `enemyBaseDef` |
| `activeEndgame.towerOfAdversity.stageResistances`, `activeEndgame.whimperingWastes.stageResistances`, `activeEndgame.doubledPawnsMatrix.stageResistances` | `*` |
| `activeEndgame.towerOfAdversity.stageResistances.*.resistances`, `activeEndgame.whimperingWastes.stageResistances.*.resistances`, `activeEndgame.doubledPawnsMatrix.stageResistances.*.resistances` | `*` |
| `builds[].sonatas` | `*` |
| `squadDiagnostics[]` | `team[]`, `currentDps`, `optimalConflictFreeDps`, `stageBuffsNotCalculated`, `dpsGainPct`, `bottlenecks[]`, `recommendedSwaps[]`, `searchLimits` |
| `squadDiagnostics[].searchLimits` | `exhaustive`, `shortlistSize` |
| `squadDiagnostics[].bottlenecks[]` | `resonator`, `issue`, `current`, `target`, `instanceId`, `deltaPct` |
| `squadDiagnostics[].recommendedSwaps[]` | `itemKind`, `instanceId`, `from`, `to`, `toSlot` |
| `topUnrolledEchoCandidates[]` | `instanceId`, `sonata`, `level`, `bestFit`, `verdict`, `locked`, `nextTune`, `fullTuning` |
| `topUnrolledEchoCandidates[].nextTune`, `topUnrolledEchoCandidates[].fullTuning` | `upgradeProbability`, `estimated`, `expectedGainPct`, `shortlistTruncated`, `noBaseline`, `expectedTuners`, `expectedEchoExp`, `echoExpEstimated` |
| `topUnrolledEchoCandidates[].fullTuning` | `upgradeProbabilityStandardError`, `expectedGainPctStandardError` |
| `waveplateRoiRanking[]` | `rank`, `action`, `dpsGainPer60Wp`, `remainingWaveplates`, `deterministic` |
| `conveneState[]` | `cardPoolType`, `pity`, `pityExact`, `guaranteed` |
| `budget` | `waveplatesPerDay`, `days`, `schedule[]` |
| `budget.schedule[]` | `day`, `action`, `waveplates` |
| `budget.schedule[].action`, `waveplateRoiRanking[].action` | `kind`, `resonatorId`, `toLevel` |
| `confirmedBanners[]` | `cardPoolType`, `featuredIds[]`, `startsAt`, `startsBasis`, `endsAt`, `endsBasis` |
| `roster` | `ownedIds[]`, `targetIds[]` |
| `builds[]` | `resonatorId`, `level`, `resonanceChain`, `weaponId`, `weaponRank`, `sonatas`, `mainEchoId`, `finalStats[]`, `scenarioId`, `dps`, `unknownFields[]` |
| `builds[].finalStats[]` | `key`, `value` |
| `coverage` | `unknownFields[]`, `poolsWithGaps[]`, `unknownMaterials[]`, `truncatedFields[]` |
| `relevantMetaGuides[]` | `resonatorSlug`, `source`, `patchVersion`, `scrapedAt`, `recommendedSets[]`, `erThreshold`, `substatPriority[]`, `topWeapons[]`, `synergies[]`, `tierRatings`, `summaryNotes` |
| `relevantMetaGuides[].topWeapons[]` | `slug`, `relativePct` |
| `relevantMetaGuides[].tierRatings` | `endgame`, `whimperingWastes`, `value` |

- Stages are keyed by stage ID. Resistances are percentages by element. Omit unavailable enemy data. Sonata values are piece counts by ID.
- `ER_SHORTFALL` has `current` and `target`. `SUBOPTIMAL_WEAPON_ASSIGNMENT` has the `instanceId` of the better weapon and `deltaPct`. Each [item](../core/account.md#identity-and-updates) is an `echo` or `weapon`. The squad's `dpsGainPct` covers the whole move list.
- Estimated tuning includes both standard errors. Without a baseline, omit upgrade probability and expected gain.
- The [Rust schedule](../core/optimizer.md#waveplate-ranking) and ranking share the bundle's upgrade target. The example uses a Resonator level. Gain per 60 Waveplates is a percentage.
- List fields shortened for the token budget in `coverage.truncatedFields`. Keep the [guide attribution](../backend/game-data.md#convex-tables).

## Guided actions

| Action | Needs | Required behavior |
| --- | --- | --- |
| Weekly farming plan | `waveplateRoiRanking`, `budget` | Explain the seven-day schedule that Rust computed from the ranking, remaining costs, and budget. Label uncertain drops. |
| Echo bag cleanup | `topUnrolledEchoCandidates` | Explain roster-wide upgrade chances and identify candidates for review. Until the verdict limits are settled, rank by chance and recommend no disposal. Treat an unknown lock as locked. Respect incomplete coverage. Never discard an item. |
| Endgame team and swap advisor | `activeEndgame`, and one `builds` entry or a squad | Explain stage matchups and the solver's conflict-free move list. Cite exact deltas and ER shortfalls. With one imported Resonator, explain the matchup and that build, without swaps. |
| Pull and banner advisor | `roster`, `conveneState`, `confirmedBanners` | Compare roster gaps with confirmed banners, pity, and guarantee state. Flag incomplete history and unconfirmed reruns. An empty `confirmedBanners` counts as present: say that no confirmed schedule is loaded. |

Require the model to cite supplied values and say when a number is unavailable. It must not invent damage percentages, roll odds, or future dates. If a guide and the player's calculation differ, identify the assumptions behind each. Disable an action when its required inputs are missing, and say which.

For Echo cleanup, the model returns only a candidate path, a fixed action (`keep`, `reviewLater` or `tuneNext`) and a possibly empty list of references to that candidate. The client supplies all wording and lock labels.

For farming, the model selects an upgrade by its `budget.schedule[i]` path and cites the same row or its matching ranking as reasons. The browser writes all wording. It hides unsupported references and accepts no model prose.

For pull advice, the model selects a target path, a pool path and one of `pullNow`, `save`, `wait` or `completeHistory`. The client checks the selected target, roster, history and active confirmed banners before displaying its own wording. Pulling now requires a missing target featured in that pool, exact pity, a known guarantee and no gap. Only synced pools are included. Historical banners and raw pulls stay local to the calculation. Server times require a known region.

Endgame advice requires an active cycle and an owned supported Resonator. The player chooses a stage and either the supported trio or a single build. The trio uses the squad search and saved Echo cost limit. It needs the enemy level and each member’s elemental resistance. The single-build review uses default-scenario DPS and sends no swaps. Stage buffs are shown but never calculated.

Only the selected stage is sent. The browser converts its cycle end to UTC, checks expiry before sending and hides outdated replies. The model cites the cycle, squad or build, and the build to discuss first. The browser supplies elemental matchups, the entire conflict-free move list, DPS changes, Energy Regen shortfalls and search limits from those records. Unsupported references are hidden.

## Acceptance checks

Use a mock provider and synthetic configuration. Inspect outgoing destinations and bodies. Verify no provider key reaches the app backend. Test a blocked origin, a missing Forte level, an unavailable cycle, a changed provider, and an interrupted stream. Check all four actions against a fixed diagnostic and reject unsupported numeric claims.
