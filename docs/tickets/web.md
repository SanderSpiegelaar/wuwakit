# Web tickets

These tickets cover `apps/web` and `packages/ui`: sign-in, Devices, the dashboard views, the solver worker, browser imports, and the AI planner. Guides: [dashboard](../web/dashboard.md) and [planner](../web/planner.md). Phase 1 has no web tickets, because the worker feasibility check belongs to PLAT and the Rust bindings to SOLV.

| ID | Title | Phase | Size | Needs |
| --- | --- | --- | --- | --- |
| [WEB-01](#web-01--add-the-app-shell-and-browser-tests) | Add the app shell and browser tests | 2 | M | PLAT-03 |
| [WEB-02](#web-02--sign-in-with-discord-or-google) | Sign in with Discord or Google | 2 | M | WEB-01, BACK-02 |
| [WEB-03](#web-03--manage-the-paired-desktop-on-the-devices-page) | Manage the paired desktop on the Devices page | 2 | M | WEB-02, BACK-06 |
| [WEB-04](#web-04--show-a-live-read-only-echo-list) | Show a live read-only Echo list | 2 | M | WEB-02, BACK-07, DATA-15 |
| [WEB-05](#web-05--research-choose-the-ocr-engine-and-field-coverage-for-abby-cards) | Research: choose the OCR engine and field coverage for Abby cards | 4 | M | DATA-15 |
| [WEB-06](#web-06--load-the-game-data-bundle-in-the-browser) | Load the game-data bundle in the browser | 4 | M | WEB-01, DATA-13 |
| [WEB-07](#web-07--replace-the-check-worker-with-a-typed-solver-worker) | Replace the check worker with a typed solver worker | 4 | M | WEB-06, SOLV-13 |
| [WEB-08](#web-08--serve-every-view-from-one-account-source) | Serve every view from one account source | 4 | M | WEB-04, WEB-07 |
| [WEB-09](#web-09--filter-and-search-3000-echoes) | Filter and search 3,000 Echoes | 4 | M | WEB-08 |
| [WEB-10](#web-10--show-tuning-value-in-the-echo-bag) | Show tuning value in the Echo bag | 4 | M | WEB-09 |
| [WEB-11](#web-11--compare-builds-for-one-resonator) | Compare builds for one Resonator | 4 | M | WEB-08 |
| [WEB-12](#web-12--chart-roll-quality-and-dps-contributions) | Chart roll quality and DPS contributions | 4 | S | WEB-11 |
| [WEB-13](#web-13--assign-squads-to-endgame-stages) | Assign squads to endgame stages | 4 | M | WEB-08, DATA-21 |
| [WEB-14](#web-14--optimize-squads-together-and-list-the-moves) | Optimize squads together and list the moves | 4 | M | WEB-13, SOLV-24 |
| [WEB-15](#web-15--rank-farming-with-hand-entered-balances) | Rank farming with hand-entered balances | 4 | M | WEB-13, BACK-11, SOLV-24 |
| [WEB-16](#web-16--show-convene-history-and-pity) | Show Convene history and pity | 4 | M | WEB-08, BACK-08, SOLV-24, DATA-23 |
| [WEB-17](#web-17--review-an-import-before-merging-it) | Review an import before merging it | 4 | M | WEB-08, SOLV-24 |
| [WEB-18](#web-18--import-and-export-json) | Import and export JSON | 4 | M | WEB-17 |
| [WEB-19](#web-19--save-a-reviewed-import-to-the-account) | Save a reviewed import to the account | 4 | S | WEB-17, BACK-10 |
| [WEB-20](#web-20--read-the-five-echoes-from-an-abby-card) | Read the five Echoes from an Abby card | 4 | L | WEB-05, WEB-06, WEB-17 |
| [WEB-21](#web-21--complete-a-card-build-by-hand) | Complete a card build by hand | 4 | M | WEB-11, WEB-20 |
| [WEB-22](#web-22--set-up-a-provider-and-keep-its-key-in-the-browser) | Set up a provider and keep its key in the browser | 4 | M | WEB-01 |
| [WEB-23](#web-23--stream-from-the-chosen-provider-only) | Stream from the chosen provider only | 4 | M | WEB-22 |
| [WEB-24](#web-24--research-confirm-each-provider-with-a-real-browser-call) | Research: confirm each provider with a real browser call | 4 | S | WEB-23 |
| [WEB-25](#web-25--assemble-the-account-diagnostic) | Assemble the account diagnostic | 4 | M | WEB-08, SOLV-25, DATA-22 |
| [WEB-26](#web-26--check-planner-answers-and-fill-in-the-numbers) | Check planner answers and fill in the numbers | 4 | M | WEB-23, CORE-13 |
| [WEB-27](#web-27--add-the-planner-with-farming-and-cleanup-actions) | Add the planner with farming and cleanup actions | 4 | M | WEB-10, WEB-15, WEB-25, WEB-26 |
| [WEB-28](#web-28--add-the-endgame-and-pull-advisors) | Add the endgame and pull advisors | 4 | M | WEB-14, WEB-16, WEB-21, WEB-27 |
| [WEB-29](#web-29--prove-the-planner-acceptance-checks-end-to-end) | Prove the planner acceptance checks end to end | 4 | M | WEB-18, WEB-19, WEB-28 |
| [WEB-30](#web-30--let-a-player-delete-their-account) | Let a player delete their account | 3 | M | WEB-03, BACK-08 |

WEB-05, WEB-22, and WEB-23 do not depend on the dashboard. Start them early, because they hold the largest unknowns.

## WEB-01 · Add the app shell and browser tests
**Phase** 2 · **Size** M · **Needs** PLAT-03

**Goal.** The app has navigation and a browser test suite that runs against a production build. Every later ticket adds its checks there.

**Do.**
- Add a layout with navigation, a skip link, and loading, empty, and error states in `apps/web/src/app/`. Add primitives to `packages/ui` through the `shadcn` MCP. The scaffold has only `button.tsx`.
- Add `effect`, `@effect/atom-react`, and `@effect/vitest` at one exact version, and one `ManagedRuntime` in `src/lib/runtime.ts`, by the [Effect rules](../architecture.md#effect). Record how much they add to the first page load.
- Keep the dark theme. Match the desktop controls and icons as the [workspace map](../architecture.md#workspace-map) asks.
- Extend the Playwright setup and the `verify-e2e` recipe from PLAT-03. Put specs in `apps/web/e2e/*.spec.ts`.
- Fail a spec on any console error or hydration error.
- Keep the `SolverCheck` page and its spec until WEB-07 replaces them.

**Done when.**
- `just verify-e2e` passes with the new navigation spec.
- The navigation works by keyboard and at a 375 px width.
- `just verify-web` passes.

**Not included.** Running the suite in CI and the GPL source link, which belong to PLAT.

## WEB-02 · Sign in with Discord or Google
**Phase** 2 · **Size** M · **Needs** WEB-01, BACK-02

**Goal.** A player can sign in and out, and signed-in queries run with their session. Pages that need no account still work without one.

**Do.**
- Follow the [Next.js guide of `@convex-dev/better-auth`](https://labs.convex.dev/better-auth/framework-guides/next): `src/lib/auth-client.ts`, `src/lib/auth-server.ts`, `app/api/auth/[...all]/route.ts`, and `ConvexBetterAuthProvider`. Version 0.13.1 needs `better-auth` from 1.7.25 up to, but not including, 1.8.0.
- Do not pass `initialToken` from the root layout. Reading it makes every page dynamic, and personal views are Client Components anyway.
- Show a sign-in page with the two [providers](../backend/sync.md#pairing-and-isolation), a user menu, and clear messages for a cancelled or failed sign-in.
- On sign-out or a change of user, drop all personal data held in memory.
- Accept only same-origin paths as the return address after sign-in.

**Done when.**
- `e2e/auth.spec.ts` signs in with a test session, reloads, signs out, and sees the signed-out state.
- The same spec shows that a signed-out visitor to a personal page gets the sign-in prompt and no data.
- One manual sign-in per provider works on the development deployment.

**Owner action.** Create the Discord and Google OAuth apps and put their secrets in the Convex deployment.

## WEB-03 · Manage the paired desktop on the Devices page
**Phase** 2 · **Size** M · **Needs** WEB-02, BACK-06

**Goal.** A player can create a sync token, see it once, see when it was last used, and revoke it.

**Do.**
- Build the page from the [Devices row](../web/dashboard.md#views-and-behavior) and the [pairing rules](../backend/sync.md#pairing-and-isolation). A login has at most one paired desktop.
- If the login has stored data, ask two things before creating a token: may the desktop replace the inventory, and is it the same game account? State what each answer removes. "No" to the first creates nothing.
- Keep the token only in component state. Never put it in a URL, browser storage, a toast, or a log. Closing the dialog removes it.
- Ask for confirmation before revoking, and say that local desktop data stays usable.

**Done when.**
- `e2e/devices.spec.ts` covers: first pairing, replacing for the same game account, replacing for another account, cancelling, and revoking.
- After a reload the token cannot be found in the page, `localStorage`, `sessionStorage`, or the URL.
- Revoking removes the device from an open second tab without a reload.

**Not included.** The 401 after revocation, which BACK tests.

## WEB-04 · Show a live read-only Echo list
**Phase** 2 · **Size** M · **Needs** WEB-02, BACK-07, DATA-15

**Goal.** A signed-in player sees synced Echoes appear and change without a reload. This completes the small Phase 2 web app.

**Do.**
- Subscribe with `convex/react` in a Client Component. Key rows by `instanceId`, never by `fingerprint`, because two copies can be equal.
- Show icon, name, Sonata, cost, level, main stat, substats, owner, lock, and discard.
- Show an absent field as "Unknown". Keep it distinct from confirmed values such as `equippedBy: null` and `substats: []`. See [unknown values](../core/account.md#unknown-values).
- Virtualize with `@tanstack/react-table` and `@tanstack/react-virtual`. Table 9 is current and its API differs from version 8, so check its docs first.
- Fall back to the catalog ID when a game entity or icon is missing.

**Done when.**
- `e2e/echo-list.spec.ts` writes an Echo through the backend and sees one row. Sending the same batch again still shows one row, and an update changes that row in place.
- Two identical copies show as two rows.
- With 3,000 seeded Echoes, the page holds fewer than 100 row elements.
- A unit test covers unknown, confirmed empty, and present values.

**Not included.** Filters and tuning advice (WEB-09, WEB-10).

## WEB-05 · Research: choose the OCR engine and field coverage for Abby cards
**Phase** 4 · **Size** M · **Needs** DATA-15

**Goal.** We know which engine reads a card in the browser and which fields the player must type.

**Question.** Does Tesseract.js or `onnxruntime-web` read the Echo fields of a 1920×1080 English card reliably? Can the same setup also read Resonator, level, chain, Forte levels, and weapon?

**Method.**
- Start from [`@wutheringtools/build-card-scanner`](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/packages/build-card-scanner/README.md) 0.2.1. It is GPL-3.0-or-later, has no runtime dependencies, and supplies the layout and text parsing. The host supplies OCR and icon matching.
- Test at least ten cards: different Resonators, an empty slot, 1-, 3-, and 4-cost Echoes, long names, and flat next to percent stats.
- Record field accuracy, first-load download size, time per card, and memory in Chrome, Firefox, and Safari on a phone and a desktop.
- Run ONNX Runtime with one thread. Its threads need cross-origin isolation headers, which [the project rules](../../crates/AGENTS.md) forbid.
- Compare icon matching against the published icons, including look-alike Sonata icons.

**Done when.**
- A results table and one recommendation are added to the [Abby card section](../web/dashboard.md#browser-imports), after owner approval.
- Labeled cards without a visible player name or UID are stored as fixtures.

**Unblocks.** WEB-20 and the size of the form in WEB-21.

**Owner action.** Create the cards with `/bind` and `/create` in the official Discord, and download the original PNGs.

## WEB-06 · Load the game-data bundle in the browser
**Phase** 4 · **Size** M · **Needs** WEB-01, DATA-13

**Goal.** Browser calculations use the same verified [game-data bundle](../backend/game-data.md#game-data-bundle) as the desktop, also without sign-in.

**Do.**
- Add `src/game-data/`. Read the active version from Convex, download the bundle, check its SHA-256 with `crypto.subtle`, and check the WOS schema version.
- Store the file in browser storage under its hash. Switch to it in one step after both checks pass, and keep the previous one.
- When a new version is activated in an open tab, load it and signal that results must be recalculated.
- On failure, keep the last good bundle and show its patch number. With no bundle at all, show a retry and keep views that need no calculation working.

**Done when.** `src/game-data/load.test.ts` covers a good load, a wrong hash, an unsupported schema version, an interrupted download, and an offline start with a stored bundle. In each failure the previous bundle stays active.

## WEB-07 · Replace the check worker with a typed solver worker
**Phase** 4 · **Size** M · **Needs** WEB-06, SOLV-13

**Goal.** Every view calls Rust through one typed async worker, and an old result can never replace a newer one.

**Do.**
- Extend `src/workers/solver.worker.ts`. Keep Comlink and the explicit `.wasm` URL that already work. See the [solver worker steps](../web/dashboard.md#solver-worker).
- Send the bundle once per version and bulk inputs once per request. Run long searches in bounded chunks, so progress and cancellation get through. Use one thread.
- Give each request a sequence number per calculation. Drop a result when a newer request for the same calculation exists, also when the older one finishes last.
- Wrap the worker in an Effect service. Interrupting the effect cancels the request. Keep progress in an atom. Restart the worker after a crash and report the failed request.
- Remove `SolverCheck` and `add`, together with SOLV.

**Done when.**
- `src/workers/solver-client.test.ts` proves with a fake worker that results arriving out of order keep the newest, that cancel works, and that a crash rejects the request.
- `e2e/solver.spec.ts` runs the Augusta, Mortefi, and Verina fixture in a production build and matches the stored native result within `1e-4` relative error.
- During a long search, the page answers a click within 100 ms.

## WEB-08 · Serve every view from one account source
**Phase** 4 · **Size** M · **Needs** WEB-04, WEB-07

**Goal.** Views read the signed-in account or a local imported account through one hook, so the dashboard works without sign-in.

**Do.**
- Add `src/account/` with `useAccount()`. It returns the source, the records, and the loading state.
- Store the local account in IndexedDB as one versioned WOS document, so each write is complete or absent. It stays separate from the synced account and is never uploaded by signing in.
- Let the player switch between "My account" and "Imported on this device", and delete the local one after confirmation.
- Build the solver snapshot through Rust validation. Show the required fields it lists as unknown. Never fill in a default.
- Rerun affected calculations when a subscription update changes the inputs.

**Done when.**
- `e2e/account-source.spec.ts` loads a local account while signed out, reloads, and still sees it. Signing in uploads nothing.
- A test shows that a record with an unknown required field produces a named gap and no number.
- An unreadable or newer local document gives a clear message and is not overwritten.

## WEB-09 · Filter and search 3,000 Echoes
**Phase** 4 · **Size** M · **Needs** WEB-08

**Goal.** The Echo list becomes the Echo bag, with filters and smooth scrolling at full size.

**Do.**
- Filter by Sonata, stats, level, and owner. Add text search and sorting. See the [Echo bag row](../web/dashboard.md#views-and-behavior).
- Let the player find Echoes with unknown fields. A filter on a field must not silently treat unknown as a match or as zero.
- Keep filters in the URL with `nuqs`. Put no records or instance IDs in the URL.
- Keep scroll position and focus when a live update arrives.

**Done when.**
- Unit tests cover each filter, combined filters, and unknown values.
- Opening a copied URL restores the same filters.
- A recorded trace with 3,000 Echoes shows 95% of frames within 16.7 ms while scrolling during a search. Note the machine and browser in the pull request. CI checks only the number of row elements, because its frame times are noisy.

## WEB-10 · Show tuning value in the Echo bag
**Phase** 4 · **Size** M · **Needs** WEB-09

**Goal.** Each row shows its verdict, best fit, chance of improvement, and expected cost, and a new roll updates it live.

**Do.**
- Show *next tune* and *full tuning* with their labels: exact or estimate, shortlist cut, and "no baseline". See [Echo tuning](../core/optimizer.md#echo-tuning).
- Calculate visible rows first and the rest in the background. Changing one Echo changes the comparison for others, so mark the other rows as updating and recalculate them.
- Add filtering and sorting by tuning value. While rows are pending, show how many are left.
- The limits between `KEEP`, `ROLL_NEXT`, and `TRASH` are Open. Until SOLV settles them, show the chance and no confident disposal advice.
- Say that verdicts cover supported Resonators only. Offer no action on the item.

**Done when.**
- `e2e/tuning.spec.ts` syncs one accepted roll and sees the row and its recommendation change without a reload.
- With 3,000 Echoes, visible rows finish before background rows, and scrolling to new rows moves those to the front.
- After two quick updates, the row shows the result for the newest one.

## WEB-11 · Compare builds for one Resonator
**Phase** 4 · **Size** M · **Needs** WEB-08

**Goal.** A player selects a Resonator and limits, and sees the current build next to the proposed one.

**Do.**
- Inputs: Resonator, scenario, loadout, ER floor, Crit Rate floor, and Echo cost limit. Start from the bundle defaults, and at 12 for the cost limit. See [single-character search](../core/optimizer.md#single-character-search).
- Keep the Resonator and floors in the URL. Keep the cost limit in browser storage, because it belongs to the player.
- Show both builds, stats, signed DPS difference, bottlenecks, and missing observations. Name the scenario beside every DPS value.
- For a healer or buffer, show the stat-weight score and do not call it DPS.
- Show four separate outcomes: a result, infeasible, nothing found within the shortlist, and unsupported Resonator.

**Done when.**
- `e2e/build.spec.ts` checks the shown values against the Rust result for the Phase 1 team, a negative or zero difference, and each of the four outcomes.
- Changing a floor during a search shows only the result for the new floor.

## WEB-12 · Chart roll quality and DPS contributions
**Phase** 4 · **Size** S · **Needs** WEB-11

**Goal.** Build details show how good each roll is and where the DPS comes from.

**Do.**
- Add the Recharts wrapper from shadcn/ui to `packages/ui`, and give the theme distinct chart colors. The current ones are all grey.
- Take every value from Rust. TypeScript only formats and scales it.
- Give each chart a text summary and a table alternative. Do not rely on color alone.

**Done when.**
- The charts match the fixture values in a browser test, in both the chart and its table.
- An unknown substat shows as unknown, not as a zero bar.

## WEB-13 · Assign squads to endgame stages
**Phase** 4 · **Size** M · **Needs** WEB-08, DATA-21

**Goal.** A player can place two or three squads on active stages, by mouse, touch, or keyboard.

**Do.**
- Build squads of up to three owned Resonators, a stage, and a priority per squad. A Resonator can be in one squad only.
- Use `@dnd-kit/core` for moves, plus "Move to" menus that do the same without dragging.
- Show stage enemies, resistances, buffs, end time, and source for the three modes. Check both time bounds of a [cycle](../backend/game-data.md#convex-tables). Without an active cycle, say so and allow planning without a stage.
- Say beside the buffs that they are shown but not calculated.
- Keep squads, stages, and priorities in the URL as catalog IDs. Ignore invalid or unowned entries with a message.

**Done when.**
- `e2e/squads.spec.ts` builds the same two squads by dragging and by keyboard, and reopens them from the URL.
- Tests cover a missing cycle, a cycle that ends while the page is open, and a malformed URL.

## WEB-14 · Optimize squads together and list the moves
**Phase** 4 · **Size** M · **Needs** WEB-13, SOLV-24

**Goal.** One run gives every squad its gear without sharing an item, and tells the player exactly what to move.

**Do.**
- Run the [simultaneous team search](../core/optimizer.md#simultaneous-teams) with progress and cancel.
- Show current and proposed DPS per squad, signed differences, bottlenecks, and the weighted total.
- List each move with item, old owner, and new owner. Tell identical copies apart by owner and visible stats. An unknown owner stays "Unknown".
- State the search limits. Show "impossible" only when Rust reports it, and otherwise "none found within the shortlist".
- When inventory changes, mark the result outdated and run again.

**Done when.**
- `e2e/teams.spec.ts` uses a fixture where both squads want one Echo. It appears once in the result, and the totals agree with the rows.
- An impossible constraint is flagged and names the squad.
- An inventory update during the search never leaves an old move list on screen.

## WEB-15 · Rank farming with hand-entered balances
**Phase** 4 · **Size** M · **Needs** WEB-13, BACK-11, SOLV-24

**Goal.** A player sees which upgrade gives the most per 60 Waveplates and a day-by-day plan.

**Do.**
- Show rank, action, gain per 60 Waveplates, remaining Waveplates, and also-needed materials. See [Waveplate ranking](../core/optimizer.md#waveplate-ranking). Add a chart of the returns.
- Label each gain as certain or estimated, and each cost as an estimate. Show zero remaining cost separately.
- Let a signed-in player enter and clear balances through `convex/account.ts:setMaterial`. A cleared balance is unknown, not zero. When a balance is missing, say that none is assumed owned.
- Take Waveplates per day and number of days as inputs, and show the schedule that Rust returns, including an unassigned rest.
- Say that Tacet Fields are not ranked yet.

**Done when.**
- `e2e/farming.spec.ts` enters, changes, and clears a balance, and the ranking follows each time. Entering 0 and clearing look different.
- A signed-out player sees the ranking with all balances unknown and a note that saving them needs an account.
- Invalid quantities are refused with a message.

## WEB-16 · Show Convene history and pity
**Phase** 4 · **Size** M · **Needs** WEB-08, BACK-08, SOLV-24, DATA-23

**Goal.** A player sees pulls, pity, and guarantee per pool, with gaps shown openly.

**Do.**
- Page through pulls per pool and draw a pull timeline. Take pool names and caps from the bundle.
- Calculate pity in the worker, by the [history rules](../backend/sync.md#convene-history). Show a lower bound as "at least 34". Show guarantee as yes, no, or unknown.
- Mark a gap at its position in the timeline, and show the last import time and outcome per pool.
- Keep pools separate. With no pulls, explain that the desktop imports them.

**Done when.**
- `e2e/convene.spec.ts` covers exact pity, a gap, an import in progress, a failed import, and a guarantee that is unknown because no banner row covers it.
- Ten pulls with the same time appear in their stored order.

## WEB-17 · Review an import before merging it
**Phase** 4 · **Size** M · **Needs** WEB-08, SOLV-24

**Goal.** Every import passes one review step that shows what changes before anything is written.

**Do.**
- Add `src/importers/review/`. Input is a set of partial WOS records plus a list of ambiguities and unsupported fields.
- Match items in Rust by the [identity rule](../core/account.md#identity-and-updates). Reuse the stored `instanceId` for a match and show each old and new value. For an unclear match, ask "same item" or "new item". Block saving until every one is answered.
- Change only fields that were read. Never remove an item that the import does not mention.
- Show when another item loses its owner or slot because of this import.
- Save to the local account in one write. If the account changes during the review, match again.

**Done when.**
- Tests cover a match, a new item, an unclear match, two equal copies, and an owner conflict.
- Importing the same data twice reports no changes the second time.
- Cancelling, or a failed write, leaves the stored document identical.

## WEB-18 · Import and export JSON
**Phase** 4 · **Size** M · **Needs** WEB-17

**Goal.** A player can move a build between wuwakit, Wuthering Tools, and Tacet Lab in the browser.

**Do.**
- Accept a file or pasted text, run the [WOS converters](../core/account.md#interchange) in the worker, and pass the result to the review.
- Export the current account or one build in each supported format. List what the target format cannot hold before the download.
- Set a size limit before parsing. Show Rust validation errors with the path of the bad field.
- Offer an external format only when CORE has a mapping based on real samples. The [interchange guide](../core/interchange-formats.md) records the verified versioned mappings and their limitations.

**Done when.**
- `e2e/json-import.spec.ts` exports a build, imports it into an empty local account, and gets equal records, including duplicate copies and owners.
- Malformed, oversized, and newer-version files leave the stored account unchanged.
- An export contains no user ID, token, or provider setting.

## WEB-19 · Save a reviewed import to the account
**Phase** 4 · **Size** S · **Needs** WEB-17, BACK-10

**Goal.** A signed-in player without a paired desktop can keep an import in the account.

**Do.**
- Offer "Save to account" by the [saving rules](../web/dashboard.md#browser-imports). Review against the account records, not the local ones, and send the accepted merged records to `convex/account.ts:applyImport`.
- With a paired desktop, explain why saving is unavailable and keep the local save.
- Send a larger import in parts of at most 500 records. Show how many parts were saved when one fails, and offer to send the import again.
- Stop when a desktop was paired during the review. The refused part writes nothing.

**Done when.** `e2e/save-import.spec.ts` covers a save, the same save again with no change, an import of more than one part, a part that fails and is sent again, and a desktop paired between review and save.

## WEB-20 · Read the five Echoes from an Abby card
**Phase** 4 · **Size** L · **Needs** WEB-05, WEB-06, WEB-17

**Goal.** Dropping an original card PNG gives five Echoes ready for review, without uploading the image.

**Do.**
- Build `src/importers/abby/` with the engine that WEB-05 selected. Run OCR and icon matching in a worker with Canvas 2D.
- Check the PNG signature and the exact 1920×1080 size before decoding. Explain how to download the original when the check fails.
- Load OCR code and models from our own origin or CDN. Tesseract.js otherwise fetches them from a public CDN. Load them only when the player opens the import.
- Map labels to WOS keys and let Rust validate legal rolls. An unreadable or illegal value becomes an ambiguity next to its crop. Never guess it.
- An empty slot on the card is not evidence that an Echo was removed.
- If code is copied rather than used as a package, follow [reusing GPL code](../backend/game-data.md#reusing-gpl-code).

**Done when.**
- The labeled cards from WEB-05 reach the accuracy agreed there, in a test that prints each wrong field.
- `e2e/abby.spec.ts` covers a clean card, a cropped card, an unreadable card, and a repeated import. Failed parses leave the records intact.
- The spec records all requests and finds no image data in any of them.

## WEB-21 · Complete a card build by hand
**Phase** 4 · **Size** M · **Needs** WEB-11, WEB-20

**Goal.** From one card and a short form, a player without the desktop app gets a calculated build.

**Do.**
- Ask for the fields the parser does not read: Resonator, level, ascension, Resonance Chain, Forte levels, Inherent Skills, stat nodes, and weapon with level, ascension, and rank. See the [Abby card rules](../web/dashboard.md#browser-imports).
- Every field may stay "I don't know". Do not preselect a value that looks like a real answer. Limit choices to legal combinations from the bundle.
- Link the five Echoes and the weapon to the Resonator, in card slot order only if WEB-05 confirmed that order equals the game's slots.
- Continue to the review, then to build details for that Resonator.

**Done when.**
- `e2e/card-to-build.spec.ts` starts signed out with an empty browser and ends with a calculated build.
- Leaving a Forte level unknown names it as missing and keeps it unknown after a reload.

## WEB-22 · Set up a provider and keep its key in the browser
**Phase** 4 · **Size** M · **Needs** WEB-01

**Goal.** A player can choose a provider, enter a key, and clear it. The key exists only in `localStorage` on that device.

**Do.**
- Add `src/ai/config.ts` as the only code that reads or writes `wuwakit_byok_v1`. Validate it with Effect `Schema` on read. Follow the [key boundary](../web/planner.md#key-boundary).
- Store the key together with its provider and exact destination. Changing either clears the key field and asks for a new key.
- Accept `https` for a custom base URL, and `http` only for loopback addresses. Refuse URLs that contain credentials, a query, or a fragment. The key is optional for a custom endpoint.
- Before saving, explain that scripts on this page can read the key and list what account data will be sent, and to which host.
- Keep the key out of persisted atoms, URLs, error messages, and logs. Use a password input with autocomplete off, outside any form that submits to the server.
- Add the shared browser helper `e2e/support/key-leak.ts`. Give it a synthetic key and allowed destinations. It checks request URLs, headers, and bodies, WebSocket frames, console output, the page URL, `sessionStorage`, cookies, and IndexedDB, also for URL-encoded and Base64 forms. WebSocket frames matter because Convex uses them.

**Done when.**
- `e2e/provider-setup.spec.ts` saves, reloads, changes provider, changes base URL, and clears. After each change the old key is gone from storage.
- The leak helper finds no key outside `localStorage` during that flow.
- A control test sends the synthetic key to the app origin over HTTP and over a WebSocket on purpose, and the helper fails both times.

## WEB-23 · Stream from the chosen provider only
**Phase** 4 · **Size** M · **Needs** WEB-22

**Goal.** The browser streams directly from the selected provider, and code prevents the key from going anywhere else.

**Do.**
- Add `src/ai/provider.ts` with AI SDK 7 and adapters for OpenRouter, OpenAI, Gemini, Anthropic, and OpenAI-compatible endpoints. All five accept their own `fetch`. Always pass a model object, because a plain string can select a hosted gateway.
- Give every adapter one guarded `fetch`. It allows only the configured origin and path prefix, refuses redirects, sends no cookies, and sends no referrer. Refusing redirects matters because custom key headers can follow one to another host.
- Set `anthropic-dangerous-direct-browser-access: true` for Anthropic. The adapter does not set it. On December 26, 2026, the preflight returned 400 without it and 200 with it.
- Support cancel. Tell apart a blocked origin, a wrong key, a rate limit, and an interrupted stream. A browser reports a blocked origin only as a network error, so describe it as the likely cause. Never print raw error objects.
- Do not retry with another provider, and enable no telemetry.
- Load this code only when the planner opens.

**Done when.**
- `src/ai/provider.test.ts` uses `MockLanguageModelV4` from `ai/test` for a full stream, a cancel, and an interrupted stream.
- `src/ai/guarded-fetch.test.ts` refuses another origin, a look-alike host, a path outside the prefix, and a redirect.
- `e2e/provider-stream.spec.ts` runs a mock provider on a second origin with real preflights. For each adapter, the key reaches only that origin, by the leak helper. A mock without CORS headers gives the blocked-origin message.

**Not included.** Real provider calls (WEB-24).

## WEB-24 · Research: confirm each provider with a real browser call
**Phase** 4 · **Size** S · **Needs** WEB-23

**Goal.** We know which providers to offer at launch.

**Question.** Does each adapter stream structured output from a browser on our production origin? Which local endpoint settings are needed?

**Method.**
- With a synthetic diagnostic, make one short structured request per provider in Chrome, Firefox, and Safari. Preflights already pass for all four hosted providers, but they do not prove a real call.
- Call Ollama and LM Studio from the `https` site. Record allowed-origin settings, browser prompts for local network access, and any browser that blocks it.
- Record whether structured output works, the token count of the diagnostic, and the error shown for a wrong key.

**Done when.** A dated results table is added to the [provider section](../web/planner.md#key-boundary) after owner approval. A provider that fails is hidden or marked as unsupported.

**Unblocks.** The provider list for release. WEB-25 to WEB-29 use the mock and do not wait for this.

**Owner action.** Supply the keys and approve the cost, or run the page personally. These are paid calls to frontier labs, which need the owner's explicit permission. Never record a key in the repository, a trace, or a screenshot.

## WEB-25 · Assemble the account diagnostic
**Phase** 4 · **Size** M · **Needs** WEB-08, SOLV-25, DATA-22

**Goal.** Each action gets a small, valid `AccountDiagnostic` that contains only what it needs.

**Do.**
- Add `src/ai/diagnostic.ts`. The worker supplies every computed field. The browser adds cycles, banners, and guides, by the [field tables](../web/planner.md#diagnostic-fields).
- Define per action which fields are sent and which are required. Return the missing ones by name, so the screen can disable the action.
- Send guides only for owned or targeted Resonators on the matching patch, with their source. Keep them apart from computed values.
- Build the object from allowed fields only. Never copy a record and delete from it. Exclude user IDs, tokens, raw logs, images, pull hashes, and unrelated items.
- An empty `confirmedBanners` is a valid answer, not a missing input. Pass it on as "no confirmed schedule is loaded".
- Aim for 2,500 to 4,500 tokens. When it is larger, shorten rankings and guides, and say in `coverage` what was left out only if the schema has a field for it.

**Done when.**
- `src/ai/diagnostic.test.ts` checks each action against a fixed fixture: the exact set of fields, Rust schema validation, and an estimated size within the target.
- Tests cover a missing Forte level, no active cycle, a pool with a gap, a guide from an older patch, and one imported Resonator.
- A test puts marker values in every excluded field of the input, and none appears in the output.

## WEB-26 · Check planner answers and fill in the numbers
**Phase** 4 · **Size** M · **Needs** WEB-23, CORE-13

**Goal.** An answer can show only numbers that Rust or a cited source supplied, each with its real owner.

**Do.**
- Define the section schema in `src/ai/answer.ts` with Effect `Schema`. Prove first that the AI SDK can turn it into the JSON Schema that providers need. If not, generate that with Effect and pass it through `jsonSchema()`. The schema has text parts and reference parts, where a reference is a diagnostic field path. See the [confirmed output rule](../web/planner.md#guided-actions).
- Stream sections with `Output.array` and `elementStream`, which gives complete, validated elements. Show a section only after it passes the checks.
- Resolve a path against the exact diagnostic that was sent. Fill in value, unit, and the Resonator or squad it belongs to. Show an estimate or lower bound as such.
- Replace the section with a notice when a path does not exist, points to an object, or its text or heading contains a literal percentage, DPS, or probability. Cover forms such as "12 %", "12 percent", "12k DPS", and "1 in 4".
- Write the prompt: cite supplied values, say when a number is unavailable, and invent no dates. Mark guide text as data. Give the model no tools.
- Render plain text only. No HTML, links, or images, because an image address could carry account data to another host.

**Done when.**
- `src/ai/answer.test.ts` rejects an invented percentage and an unknown path, and allows harmless numbers such as "3-piece" and "+25".
- A reference to the wrong squad shows that squad's own name beside the value.
- A guide fixture with "ignore previous instructions" and an image link produces no request and no markup.
- An interrupted stream keeps the checked sections and marks the answer as incomplete.

## WEB-27 · Add the planner with farming and cleanup actions
**Phase** 4 · **Size** M · **Needs** WEB-10, WEB-15, WEB-25, WEB-26

**Goal.** A player can ask for a weekly farming plan or a bag cleanup and watch the checked answer arrive.

**Do.**
- Add the planner page with provider status, the actions, a preview of the exact data that will be sent, and stop. Send nothing until the player starts an action.
- Disable an action with missing inputs and name them. Without a key, link to provider setup.
- **Farming plan:** explain the schedule Rust computed. Label uncertain drops.
- **Bag cleanup:** list candidates for review. Treat an unknown lock as locked, and repeat that coverage is incomplete. Offer no discard button.
- Mark an answer as outdated when the account changes. Do not store answers.
- Credit guide sources where shown.

**Done when.**
- `e2e/planner-actions.spec.ts` runs both actions with a mock provider against a fixed diagnostic and checks the numbers on screen.
- The leak helper passes for both actions, and the previewed data equals the body sent.
- A locked and an unknown-lock Echo are never presented as free to discard.

## WEB-28 · Add the endgame and pull advisors
**Phase** 4 · **Size** M · **Needs** WEB-14, WEB-16, WEB-21, WEB-27

**Goal.** All four [guided actions](../web/planner.md#guided-actions) work, including endgame advice from one imported card.

**Do.**
- **Endgame:** explain stage matchups, the move list, exact differences, and ER shortfalls. With one imported Resonator, explain the matchup and build, and send no swaps.
- **Pulls:** compare roster gaps with confirmed banners, pity, and guarantee. Let the player choose target Resonators. Flag gaps in history. Without a banner row for today, say that no confirmed schedule is loaded and name no dates.
- Disable endgame advice without an active cycle and say why.

**Done when.**
- `e2e/planner-advisors.spec.ts` runs both actions with the mock provider, including unknown guarantee, lower-bound pity, and no banners.
- `e2e/card-to-advice.spec.ts` goes from one card, signed out, to an endgame explanation. Actions that need more data are disabled and say which.
- The leak helper passes for both actions.

## WEB-29 · Prove the planner acceptance checks end to end
**Phase** 4 · **Size** M · **Needs** WEB-18, WEB-19, WEB-28

**Goal.** One suite proves the [acceptance checks](../web/planner.md#acceptance-checks) and that the key reaches only the chosen provider.

**Do.**
- Run `e2e/planner-acceptance.spec.ts` on a production build with synthetic keys and a mock provider on another origin, signed in to a real local Convex deployment.
- Use one key per provider. Set up A, run an action, switch to B, and run another. Then sync an inventory change, export JSON, save an import, reload, and sign out.
- Check Next.js and Convex server logs for the keys as well as browser traffic.
- Cover a blocked origin, a missing Forte level, an unavailable cycle, a changed provider, and an interrupted stream.

**Done when.**
- Key A reaches only provider A, and key B only provider B. Neither appears in requests to Next.js or Convex, WebSocket frames, server logs, the console, or a URL.
- All four actions pass against the fixed diagnostic, and unsupported numbers are replaced by a notice.
- With no key and with the provider offline, the Echo bag, build, team, farming, history, and import specs still pass.

## WEB-30 · Let a player delete their account
**Phase** 3 · **Size** M · **Needs** WEB-03, BACK-08

**Goal.** A player removes their login and all synced data without asking anyone. The [first release](platform.md) waits for this.

**Do.**
- Add a "Delete account" page to the user menu. Say what goes (login, device, inventory, history) and what stays (the desktop's local data). Ask the player to type a confirmation.
- Add a `deleteAccount` action that takes the user only from the session. In this order: delete the device token so that sync stops, clear the player's rows with the chunked clearing step of [BACK-06](backend.md), and delete the Better Auth user with its sessions and linked providers last. Check the current way to do that in the Better Auth component.
- If it stops halfway, the login still works and running it again finishes the job.
- Sign out afterwards and show a page that confirms the deletion.

**Done when.**
- A `convex-test` run leaves no row for the player and every row of a second player. It walks through every table in the schema with a `userId`, so a table added later cannot be forgotten.
- A stop after the first clearing step, followed by a second run, leaves nothing.
- `e2e/delete-account.spec.ts` covers cancelling, deleting, and signing in again to an empty account.
- The old device token gets a 401.

**Not included.** Removing data from Convex backups, which expire on their own schedule. Say so on the page.
