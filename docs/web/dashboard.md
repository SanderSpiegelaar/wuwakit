# Web dashboard and imports

[Project guide](../README.md) · PDF pages 2, 5, 6, 10, 12, 19 to 21

The Next.js dashboard has two entry points. A signed-in player can watch a paired desktop scan update in real time. A mobile or console player can import an equipped build directly in the browser.

## Views and behavior

| View | Inputs and actions | Observable result |
| --- | --- | --- |
| Echo bag | Subscribe to [account records](../backend/sync.md#account-tables). Filter by Sonata, stats, level, owner, or tuning value. | One accepted roll updates the row and its recommendation without a reload. Scrolling stays responsive during search. |
| Build details | Select a Resonator, loadout, ER floor, and Crit Rate floor. Compare [solver results](../core/optimizer.md). | Show current and proposed stats, signed DPS differences, bottlenecks, and missing observations. |
| Endgame teams | Assign two or three squads to active Tower of Adversity or Whimpering Wastes stages. Set priorities and optimize together. | Show stage effects, team deltas, and a move list naming the item, old owner, and new owner. Flag impossible constraints. |
| Farming and history | Use upgrade rankings and per-pool Convene results. | Distinguish certain from estimated gains. Show gaps in pity history. Offer the optional [AI planner](planner.md). |

Use client components with `convex/react` for personal views. Restrict shared caching and Server Components with public data to material such as public guides and stage buffs. Keep personal queries scoped to the signed-in user.

Proposed UI tools are shadcn/ui, Tailwind, and Lucide. Use TanStack Table and Virtual for the target of 2,000 to 3,000 rows at 60 FPS. Test this target with a populated bag. Pair `@dnd-kit/core` team moves with a keyboard-accessible alternative. Proposed Recharts views cover roll quality, DPS contributions, Waveplate returns, and pull timelines.

Keep shareable filters, squad selections, and ER floors in URL state with `nuqs` when appropriate. Keep solver progress in local UI state such as Zustand. Exclude credentials and private inventory payloads from URLs.

## Solver worker

1. Build `crates/wuwa-wasm/` using `wasm-bindgen`, `serde-wasm-bindgen`, and `wasm-pack build --target web --release`.
2. Initialize the module inside `apps/web/src/workers/solver.worker.ts`. Resolve `wuwa_wasm_bg.wasm` with an explicit URL relative to the module. If the bundler cannot resolve it, stage a versioned asset under `apps/web/public/wasm/` and pass its URL to initialization.
3. Pass validated account data, patch, constraints, and stage choices through a typed async interface. The thread suggests Comlink. Keep native threading out of this build.
4. When a subscription update changes inputs, run the affected calculation again. Reject stale results arriving after a newer request. Verify the newest row and squad totals agree.

Begin with the [worker feasibility check](../plan.md#before-game-math). In a real build, confirm the WASM asset loads, the UI stays interactive, and identical inputs match native results.

## Browser imports

- **Abby card.** The player supplies an original uncompressed PNG from the official Discord bot. The thread describes `/bind` and `/create` as the source workflow. Parse in `apps/web/src/importers/` with Canvas 2D and local OCR. Evaluate `onnxruntime-web` or Tesseract.js against [card layouts](../backend/game-data.md#verification-references).
- **JSON.** Use the [WOS converters](../core/account.md#interchange) for Wuthering Tools and Tacet Lab. Support export as well as import.
- **Partial data.** Show decoded fields and ambiguities before a merge. A single card covers the visible build. Preserve unseen items and unknown Forte levels. Do not upload the image to the planner.

Check a clean card, a cropped or unreadable card, and a repeated import. A failed parse must leave existing records intact. The PDF leaves the browser write mutation and merge policy open.
