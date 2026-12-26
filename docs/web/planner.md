# Bring-your-own-key planner

[Project guide](../README.md) · PDF pages 4 to 6, 10 to 12, and 20

The player chooses a provider and requests an explanation. The Rust solver supplies the numbers. The client adds relevant guides and stage conditions, then streams advice directly from the selected provider. Scanning, optimization, and imports work without AI.

## Key boundary

The proposed browser configuration lives under `wuwa_opt_byok_v1` in `localStorage`. It includes `provider`, `apiKey`, `model`, and optional `customBaseUrl`. The thread suggests `sessionStorage` for a session-only option. An optional desktop client uses the OS credential store.

- Keep provider setup in `apps/web/src/ai/` on the client. Never pass keys to Next.js server routes, Convex, sync, URLs, telemetry, logs, or prompts. Pages 11 and 20 specify direct browser calls. This supersedes the optional relay discussed on page 6.
- Local persistence still allows page scripts to read the key. Explain that exposure and what account data will leave the device. Let the player clear the stored configuration.
- Bind a key to its selected provider and destination. Never reuse it automatically after a provider or base URL change. If the browser blocks a request, explain the origin restriction and keep calculations available.

| Proposed provider | Adapter to evaluate |
| --- | --- |
| OpenRouter | Suggested default, `@openrouter/ai-sdk-provider` |
| OpenAI or Gemini | `@ai-sdk/openai` or `@ai-sdk/google` |
| Anthropic | `@ai-sdk/anthropic`. The PDF suggests the `anthropic-dangerous-direct-browser-access` opt-in. Verify current requirements before enabling it. |
| Custom OpenAI-compatible endpoint | Player-selected base URL, including local Ollama or LM Studio. Check browser origin support. |

The thread proposes the Vercel AI SDK, Zod, and streaming text or structured output. Confirm browser support for each adapter. Treat provider output and imported guide text as untrusted content.

## Diagnostic fields

Build `AccountDiagnostic` in the browser after the [solver worker](dashboard.md#solver-worker) finishes. Select only fields needed for the action. The brief targets 2,500 to 4,500 tokens. Page 11 clips some JSON lines, so the table describes content rather than a complete wire schema.

| Field | Source and meaning |
| --- | --- |
| `schemaVersion`, `patch` | Diagnostic format and the game version used for calculations |
| `activeEndgame` | [Current cycles](../backend/game-data.md#convex-tables), end times, stage resistances, buffs |
| `squadDiagnostics` | Team members, `currentDps`, `optimalConflictFreeDps`, `dpsGainPct`, bottlenecks with actual and target values, and recommended swaps with item reference, owners, and delta. Disclose [search limits](../core/optimizer.md#simultaneous-teams). |
| `topUnrolledEchoCandidates` | Echo reference, Sonata, level, best fit, computed upgrade chance, and expected costs where available |
| `waveplateRoiRanking` | Rank, action, `dpsGainPer60Wp`, units, and `deterministic` flag |
| `conveneState` | Featured character and weapon pity, featured guarantee, and any [history gaps](../backend/sync.md#convene-history) |
| `relevantMetaGuides` | Compact, attributed guidance for owned or targeted Resonators on the matching patch |

Exclude raw logs, credentials, account identifiers, screenshots, and unrelated inventory. Flag missing inputs explicitly. Keep guide recommendations separate from measured or computed stats.

### Example field paths from page 11

| Parent | Visible keys in the example |
| --- | --- |
| `activeEndgame.towerOfAdversity` | `cycleEndsAt`, `hazardBuffs`, `stageResistances` keyed by stage |
| `squadDiagnostics[]` | `team`, `currentDps`, `optimalConflictFreeDps`, `dpsGainPct`, `bottlenecks`, `recommendedSwaps` |
| `squadDiagnostics[].bottlenecks[]` | `resonator` and `issue`. The `ER_SHORTFALL` example has `current` and `target`. The `SUBOPTIMAL_WEAPON_ASSIGNMENT` example has `deltaPct`. |
| `squadDiagnostics[].recommendedSwaps[]` | `echoFingerprint`, `from`, `to`, `dpsDeltaPct`. Resolve [physical identity](../core/account.md#identity-and-updates) before using a fingerprint to select a copy. |
| `topUnrolledEchoCandidates[]` | `fingerprint`, `sonata`, `level`, `bestFit`. The probability key is clipped in the PDF. |
| `waveplateRoiRanking[]` | `rank`, `action`, `dpsGainPer60Wp`, `deterministic` |
| `conveneState` | `featuredCharacterPity`, `guaranteedFeatured`, `featuredWeaponPity` |

## Guided actions

| Action | Required behavior |
| --- | --- |
| Weekly farming plan | Order seven days of spending by the computed Waveplate ranking and the player's budget. Label uncertain drops. |
| Echo bag cleanup | Explain roster-wide upgrade chances and identify candidates for review. Respect locks and incomplete coverage. Never discard an item. |
| Endgame team and swap advisor | Explain stage matchups and the solver's conflict-free move list. Cite exact deltas and ER shortfalls. |
| Pull and banner advisor | Compare roster gaps with confirmed banners, pity, and guarantee state. Flag incomplete history and unconfirmed reruns. |

Require the model to cite supplied values and say when a number is unavailable. It must not invent damage percentages, roll odds, or future dates. If a guide and the player's calculation differ, identify the assumptions behind each.

## Acceptance checks

Use a mock provider and synthetic configuration. Inspect outgoing destinations and bodies. Verify no provider key reaches the app backend. Test a blocked origin, a missing Forte level, an unavailable cycle, a changed provider, and an interrupted stream. Check all four actions against a fixed diagnostic and reject unsupported numeric claims.
