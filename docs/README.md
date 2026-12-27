# wuwakit project guide

wuwakit helps Wuthering Waves players decide which Echo to tune, how to equip several squads at once, and where to spend their next Waveplates. A native Rust companion observes play. A web dashboard works with synced data or imports. Both use the same solver.

**Status** · Decisions confirmed and work split into [tickets](tickets/README.md). The repository has an empty workspace and the first fixtures. Start with the [two feasibility checks](plan.md#before-game-math).

## Find your task

Read the matching page first. Follow its links only when the change crosses a component boundary.

| Task or search term | Start here | PDF pages |
| --- | --- | --- |
| Pick a ticket or see the build order | [Tickets](tickets/README.md) | |
| Choose the next milestone, set up macOS and Windows, check readiness | [Build plan](plan.md) | 3, 4, 12, 13, 20, 21 |
| Locate a crate, choose tooling, trace data ownership | [Architecture and workspace](architecture.md) | 6, 18 to 21 |
| Change WOS, Echo identity, stats, or JSON converters | [Account model](core/account.md) and [external JSON formats](core/interchange-formats.md) | 7 to 10 |
| Implement formulas, loadout search, tuning EV, or Waveplate ROI | [Optimizer](core/optimizer.md) | 3, 5, 7, 11 |
| Capture a frame, run OCR, or display the GPUI overlay | [Watch Mode](desktop/scanner.md) | 2, 3, 7, 8, 18, 19 |
| Record screenshots and clips, label test data, compare HDR with SDR | [Fixture guide](desktop/fixtures.md) | 12 to 18 |
| Import Convene history, pair a device, persist or sync account data | [Local state and Convex sync](backend/sync.md) | 5, 8 to 10, 19, 20 |
| Check publication rights and credits | [Data sources](data-sources.md) | |
| Find upstream sources, refresh a patch, or change a manifest | [Game data and references](backend/game-data.md) | 1 to 5, 8 to 12, 20 |
| Build the Echo table, team planner, WASM worker, or Abby import | [Web dashboard](web/dashboard.md) | 10, 19 to 21 |
| Change provider routing, prompt inputs, or planning modes | [BYOK planner](web/planner.md) | 4 to 6, 10, 11, 20 |

## Rules for every task

- Observe only what the player chooses to show. No process memory access, injection, game automation, or administrator requirement. Make no guarantee about anti-cheat enforcement.
- Keep the desktop scan and calculations usable offline with cached game data. Sync and AI are separate choices.
- Compute game numbers in Rust. Run the same code in WebAssembly on the web. The model explains results and flags missing evidence.
- Keep provider keys on the user's device. Only the chosen provider receives its key. Keep game log credentials out of sync, diagnostics, and fixtures.
- Preserve uncertainty. An unread field, an unobserved item, and an empty slot mean different things.

## Decisions

The project owner confirmed these on December 26, 2026. The guides mark them **Confirmed**. Change a row here first if a ticket needs a different choice.

| # | Decision | Choice | Status | Tickets that depend on it |
| --- | --- | --- | --- | --- |
| 1 | Project licence | GPL-3.0. Wuthering Tools code and fixtures may be reused with attribution. | Confirmed | Nothing |
| 2 | Crate names | Folders are `wuwa-*` and Cargo packages are `wuwakit-*`, as in the workspace. These guides use the folder names. | Confirmed | Nothing |
| 3 | [Identity of Echo and weapon copies](core/account.md#identity-and-updates) | Generated `instance_id`. Unclear matches wait on the client until the player answers. | Confirmed | WOS types, sync, team search |
| 4 | [Formula scope](core/optimizer.md#combat-math) | Phase 1 team: Augusta, Mortefi, and Verina. Single hits recorded in the game. A second team in Phase 3. | Confirmed | Phase 1 exit check |
| 5 | [Score and improvement](core/optimizer.md#single-character-search) | DPS in a named scenario, stat weights for healers and buffers, stage buffs shown but not calculated. Best build with the Echo against best build without it, estimated by sampling at three or more empty slots. | Confirmed | Search and tuning |
| 6 | [Sync payload and ordering](backend/sync.md#diff-payload) | One inventory writer and one game account per login. Ordered batches of whole records. | Confirmed | Phase 2 sync |
| 7 | [Farming inputs](core/optimizer.md#waveplate-ranking) | Upgrades with sourced yields first, balances entered by hand, Tacet Fields later | Confirmed | Phase 3 farming |
| 8 | [Saving browser imports](web/dashboard.md#browser-imports) | Local without sign-in. Saved to the account only when no desktop is paired. | Confirmed | Phase 4 imports |
| 9 | [Banner source](backend/game-data.md#verification-references) and [checked planner output](web/planner.md#guided-actions) | Table maintained by hand. The model points to values and the client shows them. | Confirmed | Phase 4 planner |
| 10 | [TypeScript library](architecture.md#effect) | Effect 4 in the web app and ingestion. Convex functions keep Convex validators. | Confirmed | Web and data tickets |
| 11 | [Web hosting](architecture.md#tooling-proposed-in-the-thread) | Cloudflare Workers through OpenNext, not vinext | Confirmed | PLAT-03, PLAT-09, PLAT-12 |

Still **Open**, needing evidence rather than a choice: [tuning verdict limits](core/optimizer.md#echo-tuning) and drop rates for Tacet Fields and [Waveplate activities](../scripts/ingest/content/yields.json).

## How to interpret the brief

The source is the Gemini export *Branch • Wuthering Waves 4.0 Overview*, dated December 26, 2026. Page numbers refer to the PDF. Pages 1 to 3 explain the original rerun and optimizer questions. They supply context, not a banner calendar or a promise of account safety.

On the original Mac, the attachment is at `~/.t3/userdata/attachments/617cb5d1-d30d-4197-af68-ec11b8f4b4b3-3d99b5a9-3b2e-45e5-9912-0ef2613220f6-pdf.pdf`. The PDF stays outside the repository. On other machines, use the guides below each task or locate the export by title.

The user's final stack request on page 18 takes precedence over the earlier egui and generic SPA examples. Paths, packages, budgets, and schedules describe proposed work. Check external APIs, versions, data rights, and platform behavior before depending on them. **Proposed** marks a recommendation awaiting the owner. **Open** marks a question the thread leaves unresolved. Acceptance checks translate the brief into observable behavior.
