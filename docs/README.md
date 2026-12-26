# wuwakit project guide

wuwakit helps Wuthering Waves players decide which Echo to tune, how to equip several squads at once, and where to spend their next Waveplates. A native Rust companion observes play. A web dashboard works with synced data or imports. Both use the same solver.

**Status** · Design brief. The repository has no app, build commands, or fixtures yet. Start with the [two feasibility checks](plan.md#before-game-math) if the workspace is still empty.

## Find your task

Read the matching page first. Follow its links only when the change crosses a component boundary.

| Task or search term | Start here | PDF pages |
| --- | --- | --- |
| Choose the next milestone, set up macOS and Windows, check readiness | [Build plan](plan.md) | 3, 4, 12, 13, 20, 21 |
| Locate a crate, choose tooling, trace data ownership | [Architecture and workspace](architecture.md) | 6, 18 to 21 |
| Change WOS, Echo identity, stats, or JSON converters | [Account model](core/account.md) | 7 to 10 |
| Implement formulas, loadout search, tuning EV, or Waveplate ROI | [Optimizer](core/optimizer.md) | 3, 5, 7, 11 |
| Capture a frame, run OCR, or display the GPUI overlay | [Watch Mode](desktop/scanner.md) | 2, 3, 7, 8, 18, 19 |
| Record screenshots and clips, label test data, compare HDR with SDR | [Fixture guide](desktop/fixtures.md) | 12 to 18 |
| Import Convene history, pair a device, persist or sync account data | [Local state and Convex sync](backend/sync.md) | 5, 8 to 10, 19, 20 |
| Find upstream sources, refresh a patch, or change a manifest | [Game data and references](backend/game-data.md) | 1 to 5, 8 to 12, 20 |
| Build the Echo table, team planner, WASM worker, or Abby import | [Web dashboard](web/dashboard.md) | 10, 19 to 21 |
| Change provider routing, prompt inputs, or planning modes | [BYOK planner](web/planner.md) | 4 to 6, 10, 11, 20 |

## Rules for every task

- Observe only what the player chooses to show. No process memory access, injection, game automation, or administrator requirement. Make no guarantee about anti-cheat enforcement.
- Keep the desktop scan and calculations usable offline with cached game data. Sync and AI are separate choices.
- Compute game numbers in Rust. Run the same code in WebAssembly on the web. The model explains results and flags missing evidence.
- Keep provider keys on the user's device. Only the chosen provider receives its key. Keep game log credentials out of sync, diagnostics, and fixtures.
- Preserve uncertainty. An unread field, an unobserved item, and an empty slot mean different things.

## Open decisions that affect more than one component

| Before implementing | Resolve first |
| --- | --- |
| Deduplication, gear swaps, or sync removals | [How to track identical Echoes and upgrades](core/account.md#identity-and-updates) |
| Tuning verdicts or farming advice | [Roll probabilities and decision thresholds](core/optimizer.md#echo-tuning) and [material costs and drop rates](core/optimizer.md#waveplate-ranking) |
| Bidirectional sync or imports into an existing account | [Write ordering and ownership](backend/sync.md#account-tables) |
| Banner advice | [Pool rules and partial history](backend/sync.md#convene-history) and [a confirmed schedule](backend/game-data.md#verification-references) |

## How to interpret the brief

The source is the Gemini export *Branch • Wuthering Waves 4.0 Overview*, dated December 26, 2026. Page numbers refer to the PDF. Pages 1 to 3 explain the original rerun and optimizer questions. They supply context, not a banner calendar or a promise of account safety.

On the original Mac, the attachment is at `~/.t3/userdata/attachments/617cb5d1-d30d-4197-af68-ec11b8f4b4b3-3d99b5a9-3b2e-45e5-9912-0ef2613220f6-pdf.pdf`. The PDF stays outside the repository. On other machines, use the guides below each task or locate the export by title.

The user's final stack request on page 18 takes precedence over the earlier egui and generic SPA examples. Paths, packages, budgets, and schedules describe proposed work. Check external APIs, versions, data rights, and platform behavior before depending on them. **Open** marks a decision the thread leaves unresolved. Acceptance checks translate the brief into observable behavior.
