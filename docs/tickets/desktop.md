# Desktop tickets

These tickets cover `crates/wuwa-desktop` and `crates/wuwa-logs`: the main window, local storage, sync client, Convene import, HUD, and tray. Recognition belongs to VIS, matching rules to CORE, tuning math to SOLV, and packaging to PLAT.

Today `wuwa-desktop` opens one GPUI window with a label, and `wuwa-logs` is empty. Library facts below were checked on 26 December 2026 against `gpui-kit` 1.1.0 (GPUI 0.3.0), `rusqlite` 0.44.0, `keyring` 4.2.0, `tray-icon` 0.29.0, and `global-hotkey` 0.11.0.

| ID | Title | Phase | Size | Needs |
| --- | --- | --- | --- | --- |
| DESK-01 | Confirm the Convene data contract | 2 | S | none |
| DESK-02 | Build the app foundation | 2 | M | none |
| DESK-03 | Store inventory and the sync queue in SQLite | 2 | M | DESK-02, CORE-02 |
| DESK-04 | Turn observations into stored items | 2 | L | DESK-03, CORE-11 |
| DESK-05 | Download and switch patch data | 2 | M | DESK-02, CORE-09, DATA-13 |
| DESK-06 | Run Watch Mode in the background | 2 | M | DESK-04, DESK-05, VIS-15 |
| DESK-07 | Build the main window and Watch view | 2 | M | DESK-06, VIS-06 |
| DESK-08 | Add the inventory view | 2 | M | DESK-04, DESK-07 |
| DESK-09 | Add the unclear matches view | 2 | M | DESK-04, DESK-07 |
| DESK-10 | Send inventory changes | 2 | L | DESK-03, BACK-07 |
| DESK-11 | Pair a device and show sync status | 2 | M | DESK-07, DESK-10, WEB-03 |
| DESK-13 | Find the Convene history URL | 2 | M | DESK-02 |
| DESK-14 | Fetch and normalize Convene history | 2 | M | DESK-01, DESK-13, CORE-04, DATA-14 |
| DESK-15 | Import Convene history into SQLite | 2 | M | DESK-03, DESK-05, DESK-07, DESK-14 |
| DESK-16 | Send Convene history | 2 | M | DESK-11, DESK-15, BACK-08 |
| DESK-17 | Show a click-through HUD on Windows | 3 | L | DESK-06, PLAT-02 |
| DESK-18 | Show live tuning advice | 3 | L | DESK-17, SOLV-12 |
| DESK-19 | Add tray and hotkey controls | 3 | M | DESK-07, DESK-17 |
| DESK-20 | Support the HUD on macOS | 3 | M | DESK-18, VIS-21 |
| DESK-21 | Support the HUD on Linux | 3 | L | DESK-18, VIS-20 |

## DESK-01 · Confirm the Convene data contract

**Phase** 2 · **Size** S · **Needs** none

**Goal.** Answer whether the desktop may and can read Convene history the way [the guide](../backend/sync.md#convene-history) describes. The guide requires this before any live integration.

**Do.**
- Question: do the log path, URL, request, and response still match the guide, and do Kuro's terms allow this use?
- Method: read the current terms. Then the owner opens Convene History in the game and runs one manual query with their own temporary URL.
- Record the response field names, the status and body for an expired URL, the order of the pulls, the time format, and the `svr_id` for that server.
- Check which log files hold the URL. In November 2026 one tracker reported that the game [replaced `KRWebView.exe`](https://github.com/GoneTone/wuthering-waves-convene-gacha-analyzer/pull/93), so the `KRSDKWebView/debug.log` path may be out of date. That tracker still finds the URL in `Client.log`.
- Do not adopt that tracker's network interception. It needs administrator rights, which wuwakit never requests.
- Write the findings into the guide with IDs, tokens, and pull data removed. Build a fabricated response file for tests.

**Done when.**
- The guide states the confirmed contract and the date of the check, or says that live import is blocked and why.
- `crates/wuwa-logs/tests/fixtures/` has a fabricated log and response with the real field names and no real identifiers.

**Unblocks.** DESK-14. DESK-13 can start with fabricated logs.

**Owner action.** Run the query with a real account on Windows, and accept the reading of the terms.

## DESK-02 · Build the app foundation

**Phase** 2 · **Size** M · **Needs** none

**Goal.** The app starts with checked configuration, a data folder, redacted log files, and a Tokio runtime that GPUI code can await.

**Do.**
- Add `config`, `paths`, `logging`, and `runtime` modules. Keep `main.rs` to startup only.
- Load `crates/wuwa-desktop/.env` in debug builds only, as [its example](../../crates/wuwa-desktop/.env.example) says. Release builds use compiled-in URLs.
- Use the platform's local data folder with a `wuwakit` subfolder. See [local state](../backend/sync.md#local-state).
- Own one Tokio runtime for the app. Run `reqwest` futures on it, and await their join handles from `cx.spawn`, so that the UI thread never blocks.
- Write rolling logs with `tracing` and `tracing-appender`. Wrap tokens and history URLs in a type whose `Debug` output is redacted.
- Take an exclusive lock file in the data folder. A second instance shows a message and exits, because the database may have only one writer.
- Add `gpui-kit` with `test-support` as a dev dependency for headless tests.

**Done when.**
- `cargo nextest run -p wuwakit-desktop` passes with tests `release_config_ignores_env_file`, `secret_is_redacted_in_log_file`, and `second_instance_is_refused`.
- A `#[gpui_kit::test]` test awaits a Tokio task and updates an entity.
- `just verify-win-compile` passes.

## DESK-03 · Store inventory and the sync queue in SQLite

**Phase** 2 · **Size** M · **Needs** DESK-02, CORE-02

**Goal.** Accepted records survive a crash, and a record can never be saved without its queue entry.

**Do.**
- Add a `store` module. One thread owns the `rusqlite` connection. Other code sends it requests and awaits replies.
- Use the `bundled` feature so players need no system SQLite. It compiles C, so check the Windows cross-check early.
- Create versioned migrations with `PRAGMA user_version`. Refuse a database from a newer app version and leave it unchanged.
- Tables: items (`kind`, `id`, WOS JSON, time per screen group), outbox, rejected changes, pending matches, pulls, coverage, and settings.
- An outbox row holds a sequence number, a local write ID, the full record at write time, and an optional `batchId`. DESK-10 depends on this shape. See [diff payload](../backend/sync.md#diff-payload).
- Queue changes only while a device is paired. Pairing later queues the whole snapshot (DESK-11).
- Validate records through `wuwa-schema` on write. Store absent fields as absent, never as a default. See [unknown values](../core/account.md#unknown-values).

**Done when.**
- `record_and_queue_entry_commit_together` injects a failure between the two writes and finds neither.
- `unknown_fields_stay_absent_after_reload`, `newer_schema_is_refused`, and `unpaired_write_queues_nothing` pass.
- `just verify-win-compile` passes with bundled SQLite.

## DESK-04 · Turn observations into stored items

**Phase** 2 · **Size** L · **Needs** DESK-03, CORE-11

**Goal.** Each stable observation updates the right item, creates a new one, or waits for the player, following [identity and updates](../core/account.md#identity-and-updates).

**Do.**
- Add an `inventory` module with the in-memory account and a capture session. CORE supplies the pure matching rule. This module supplies its inputs: stored items, items seen in this session, and the item in a continuous Upgrade or Tune session.
- End the session when capture pauses, a stable `Unknown` appears, or an Upgrade or Tune screen closes without a stable final reading.
- Save the item, any displaced owner and slot, and their queue entries as one local write.
- Keep a time per screen group and ignore an older reading for that group.
- Store an unclear match in the pending list only. Seeing the same item again updates that entry. Tuning it within one session also updates that entry.
- Expose commands for later views: answer a match, add an identical copy, and remove an item. A new copy gets its own ID and starts with an unknown owner, slot, lock, and discard state.
- Never remove anything because it was not seen.

**Done when.**
- Tests cover every case in the guide's list: a swap between two Resonators, one item revisited, two equal copies, tuning one copy, a Transducer change, and two identical weapons.
- `interrupted_session_makes_later_change_unclear`, `older_group_reading_is_ignored`, `pending_item_is_not_queued`, and `swap_shares_one_write_id` pass.

**Not included.** The matching rule itself (CORE) and the views (DESK-08, DESK-09).

## DESK-05 · Download and switch patch data

**Phase** 2 · **Size** M · **Needs** DESK-02, CORE-09, DATA-13

**Goal.** The desktop picks up a new patch without a new binary and keeps working offline with the last good data.

**Do.**
- Add a `patch_data` module. Call the public `GET /api/manifest/latest` at startup. It needs no token. See the [HTTP contract](../backend/sync.md#http-contract).
- Download the [game-data bundle](../backend/game-data.md#game-data-bundle), [scanner manifest](../backend/game-data.md#scanner-manifest), and models to a staging folder. Check each SHA-256 and the WOS schema version, then switch in one step.
- Keep the previous version for rollback. Fetch models on first use of Watch Mode.
- The manifest fields are optional, so a version may have a bundle and no scanner data. Calculations then work and Watch Mode explains what is missing.
- Never switch data during a capture session.

**Done when.**
- Tests against a local HTTP server pass: `interrupted_download_keeps_old_version`, `wrong_hash_is_rejected`, `unsupported_schema_is_rejected`, and `offline_start_uses_cache`.
- A second start with an unchanged version downloads no files.

## DESK-06 · Run Watch Mode in the background

**Phase** 2 · **Size** M · **Needs** DESK-04, DESK-05, VIS-15

**Goal.** A recorded clip runs through recognition into SQLite without a game, a window, or a network.

**Do.**
- Add a `watch` module that owns the VIS pipeline on its own thread. States: stopped, starting, watching, suspended with a reason, and failed.
- Pass stable observations to DESK-04 and screen changes to its capture session.
- Publish the current `ScreenState`, the current item, and the time of the last accepted reading. The Watch view and HUD both read this.
- On permission loss or an unsupported surface, suspend and clear the current item so that no stale advice stays visible.
- Drop old frames when recognition falls behind. Never drop an accepted observation.

**Done when.**
- `replay_steady_clip_offline` stores the clip's labelled `unique_count`, and `replay_rapid_clip_offline` stores no mixed record. Both report a missing [heavy fixture](../desktop/fixtures.md#label-and-replay) as skipped, not passed.
- `permission_loss_clears_current_item` and `stop_ends_capture_session` pass.

## DESK-07 · Build the main window and Watch view

**Phase** 2 · **Size** M · **Needs** DESK-06, VIS-06

**Goal.** The player can choose a capture source, start and stop Watch Mode, and always see whether capture is running.

**Do.**
- Build the window with `gpui-kit` widgets only: `TitleBar`, `Sidebar`, and `StatusBar`. Plan entries for Watch, Inventory, Unclear matches, Convene, and Sync. Add each entry with its view, not before.
- Watch view: source picker, start or stop, current state and reason, last accepted item, and the Echo cost limit. Save the source and the limit in settings.
- On Linux the system portal shows its own picker, so the view opens that instead of a list.
- Show a visible capture state on every page. The guide requires [visible capture](../desktop/scanner.md).
- Cover the empty, loading, missing patch data, and permission denied states. Use theme tokens and the dark theme, so that the app matches the web dashboard.
- Read the `gpui-kit` and `gpui-kit-design-guides` skills first.

**Done when.**
- Headless `#[gpui_kit::test]` tests start and stop a fake source by click and by keyboard, and reload the saved cost limit.
- The author has checked dark and light screenshots from the `gpui-kit` driver.

## DESK-08 · Add the inventory view

**Phase** 2 · **Size** M · **Needs** DESK-04, DESK-07

**Goal.** The player can find a stored Echo or weapon, remove one that is gone, and add a second identical copy.

**Do.**
- List Echoes and weapons in a virtualized `DataTable`, with row identity from `instanceId`. Add name search. Show unknown fields as unknown.
- Remove asks for confirmation, names the item, and queues an explicit `remove`.
- Offer "Add identical copy" on the item and on the last scanned item in the Watch view.
- Explain in the empty state that an item missing from a scan is never removed automatically. A Modifier change is one reason to [remove an old copy](../core/account.md#identity-and-updates).

**Done when.**
- UI tests cover a cancelled removal, a confirmed removal with one queue entry, and an added copy with a new ID.
- A generated inventory of 3,000 Echoes scrolls and searches without blocking the UI thread.

**Not included.** Editing stats by hand, filters by stat, and a Resonator view. The dashboard covers browsing.

## DESK-09 · Add the unclear matches view

**Phase** 2 · **Size** M · **Needs** DESK-04, DESK-07

**Goal.** The player can settle each unclear match, and only then does it reach sync or the solver.

**Do.**
- Show the observed item beside each possible stored item and mark the values that differ. There can be several candidates.
- "Same item" updates the chosen item and keeps its ID. "New item" creates one.
- "Dismiss" removes only that pending match, leaving stored items and sync unchanged.
- Check the candidates again when the player answers. One may have changed or been removed since the scan.
- Show the number of open matches in the sidebar. Never interrupt play with a dialog.

**Done when.**
- UI tests cover both answers, two candidates, and a candidate removed before the answer.
- `answer_applies_owner_displacement_in_one_write` passes.

## DESK-10 · Send inventory changes

**Phase** 2 · **Size** L · **Needs** DESK-03, BACK-07

**Goal.** Queued changes reach Convex in order, exactly once in effect, through lost responses and restarts.

**Do.**
- Add a `sync` module that follows the [diff payload](../backend/sync.md#diff-payload). Send one batch at a time, after a 500 ms debounce, with at most 250 changes.
- Save the `batchId` and its members before sending. After a crash or a lost response, send the same batch again.
- Never split one local write across two batches.
- On 200, delete the acknowledged rows. On 401, pause until a new token is entered.
- On 400, move the change at `index` and its whole local write to the rejected list. Send the rest under a new `batchId`.
- Retry network errors, 429, and 5xx with exponential backoff, random jitter, and an upper limit. Keep scanning while offline.
- Clear a rejected change when a later change for the same item is accepted.
- Take the token from a small trait, so that tests need no OS credential store.

**Done when.**
- Tests against a local HTTP server pass: `lost_response_then_newer_edit_survives`, `restart_resends_same_batch_id`, `rejected_write_is_set_aside_whole`, `unauthorized_pauses`, and `swap_is_never_split`.
- No test log contains the token.

## DESK-11 · Pair a device and show sync status

**Phase** 2 · **Size** M · **Needs** DESK-07, DESK-10, WEB-03

**Goal.** The player pastes a token, sees the local inventory upload, and understands when sync stops.

**Do.**
- Store the token with `keyring` through `v1::Entry`. If the OS store is unavailable, show the error. Never fall back to a file.
- Read `WUWAKIT_DEV_SYNC_TOKEN` only under `#[cfg(debug_assertions)]`.
- On pairing, replace the old outbox with upserts for the whole snapshot in one transaction. The [pairing flow](../backend/sync.md#pairing-and-isolation) has already cleared the server's inventory.
- Sync view: masked token field, remove token, and the states not paired, up to date, sending, waiting to retry, and paused. List rejected changes with the server's reason.
- After a 401, say that the device was revoked or replaced, and that local data is intact.
- Removing the token deletes it from the OS store and stops sync. It does not revoke the device, so point to the Devices page.

**Done when.**
- Tests pass for `pairing_replaces_outbox_with_snapshot`, `revoked_device_keeps_local_data`, and `missing_credential_store_is_reported`.
- Against a dev deployment: pair, scan, revoke, and pair again. The browser shows each item once.
- An upload of 3,000 generated Echoes, cut off halfway and resumed, ends with exactly 3,000 in Convex. BACK-09 measures the batch limits.
- A real token round-trips through Windows Credential Manager and macOS Keychain.

**Owner action.** Run the Credential Manager check on a Windows PC.

## DESK-13 · Find the Convene history URL

**Phase** 2 · **Size** M · **Needs** DESK-02

**Goal.** Given a game folder, `wuwa-logs` returns the latest history URL without writing it anywhere.

**Do.**
- Add `locate` and `log_url` modules. Try known install folders and Windows uninstall entries, then let the player choose a folder.
- Accept the launcher folder as well as the game folder.
- Read `Client.log` and the WebView log with shared access, because the game keeps them open.
- Decode newer `Client.log` files in memory. The [reference extractor](https://github.com/hyjing/shenghen-wuwa-analysis) picks the XOR key per byte: `0xA5` for an odd byte and `0xEF` for an even one. It is MIT licensed, so keep its notice if code is ported.
- Accept only the expected HTTPS hosts and take the newest match. Parse the parameters into a type with redacted `Debug` output.

**Done when.**
- Tests with fabricated logs pass: plain, obfuscated, several URLs, truncated file, no URL, and an unexpected host.
- `history_url_never_reaches_logs` passes.
- `cargo nextest run -p wuwakit-logs` passes on macOS and Windows.

## DESK-14 · Fetch and normalize Convene history

**Phase** 2 · **Size** M · **Needs** DESK-01, DESK-13, CORE-04, DATA-14

**Goal.** `wuwa-logs` turns one temporary URL into normalized pulls and a separate result for each pool.

**Do.**
- Send one request per pool type from patch data to the host that DESK-01 confirmed. Do not hardcode the pool list.
- Return found, empty, or failed for each pool. One failed pool does not discard the others.
- Tell an expired URL apart from a network error, so the view can ask the player to reopen Convene History.
- Compute `timeOrdinal` and `pullHash` as [step 4](../backend/sync.md#convene-history) defines them. Count positions from the oldest pull, whatever order the server uses.
- Keep the raw server time beside the converted time. An unknown server is an error, not a guessed time zone.

**Done when.**
- Tests pass for `ten_pull_has_ten_distinct_hashes`, `overlapping_imports_share_hashes`, `one_failed_pool_keeps_the_rest`, `expired_url_is_reported`, and `unknown_server_is_rejected`.
- Errors never contain the URL, player ID, or record ID.

**Not included.** Pity and guarantee. SOLV calculates them and the dashboard shows them.

## DESK-15 · Import Convene history into SQLite

**Phase** 2 · **Size** M · **Needs** DESK-03, DESK-05, DESK-07, DESK-14

**Goal.** The player imports history from the main window, and older pulls survive after the game stops returning them.

**Do.**
- Convene view: find or choose the game folder, import, progress per pool, and a result per pool with counts and gaps. Say what is read and where the request goes before the first import.
- Save pulls and coverage in one transaction per pool. Apply the [coverage table](../backend/sync.md#convene-history), including `gapEndsAt`, empty results, and failures.
- Compare the local hash of `player_id` and server with the first one seen. On a mismatch, write nothing and explain that this database belongs to another game account. The hash stays in SQLite and is never queued.
- Drop the URL and its parameters from memory when the import ends.

**Done when.**
- Tests cover all three rows of the coverage table, a repeated import, and an import that starts after the newest stored pull.
- `other_account_import_writes_nothing` passes.
- UI tests cover no folder found, an expired URL, and a partial failure.

## DESK-16 · Send Convene history

**Phase** 2 · **Size** M · **Needs** DESK-11, DESK-15, BACK-08

**Goal.** Imported history reaches Convex with correct coverage, including history imported before pairing.

**Do.**
- Extend `sync` with the [pulls payload](../backend/sync.md#pulls-payload). Send at most 250 pulls per request, oldest first.
- Send coverage with the first request as `in_progress`, and again with the last request as `complete`. A single request sends `complete` at once.
- Finish one import before starting the next. Resume after a restart with the same `lastImportAt`.
- Send coverage for empty and failed pools too.
- On pairing, mark all stored pulls and coverage as unsent.
- Share backoff and the 401 pause with DESK-10. A rejected pulls request must not block inventory changes.

**Done when.**
- Tests against a local HTTP server pass: `import_over_250_pulls_ends_complete`, `restart_resumes_same_import`, `empty_pool_sends_coverage`, and `pairing_resends_history`.
- Against a dev deployment, replaying an overlapping import reports the old pulls as `existing`.

## DESK-17 · Show a click-through HUD on Windows

**Phase** 3 · **Size** L · **Needs** DESK-06, PLAT-02

**Goal.** A transparent window stays above the game, shows placeholder text on recognized screens, and never takes a click or focus.

**Do.**
- Add a `hud` module with a platform trait and a `#[cfg(target_os = "windows")]` implementation. Reuse what the [feasibility check](../plan.md#before-game-math) proved.
- Open a `WindowKind::PopUp` window with a transparent background and `focus: false`. GPUI then sets topmost and tool-window styles and shows it without activation.
- GPUI has no click-through option on Windows. Get the `HWND` through `raw-window-handle` and add `WS_EX_TRANSPARENT`, `WS_EX_LAYERED`, and `WS_EX_NOACTIVATE`. Write a `// SAFETY:` comment for each `unsafe` block.
- GPUI has no call to hide a single window. Render nothing when the HUD should be hidden. The window is transparent and click-through, so it can stay open.
- Follow the game window when it moves, changes monitor or DPI, or is minimized. Keep the HUD off the panel that the scanner reads.
- Show it only on `EchoBag`, `EchoUpgrade`, `EchoTune`, and `TuneResult`. Hide it at once on `Unknown` or when capture is suspended.
- If the styles break drawing, record the evidence before considering `adabraka-gpui`, as the [overlay guide](../desktop/scanner.md#overlay) describes.

**Done when.**
- Headless tests cover visibility for each `ScreenState` and for suspension.
- `just verify-win-compile` passes.
- A Windows record lists OS version, DX11 or DX12, windowed or fullscreen, SDR or HDR, and build mode. For each it states whether clicks reach the game, focus stays there, and captured frames contain no HUD pixels.

**Owner action.** Run the live checks on a Windows PC with the game.

## DESK-18 · Show live tuning advice

**Phase** 3 · **Size** L · **Needs** DESK-17, SOLV-12

**Goal.** Clicking an Echo shows a verdict, the best-fit Resonators, chance of improvement, and expected cost, calculated locally.

**Do.**
- Build a validated snapshot from stored items, without pending matches, and call the native solver off the UI thread.
- Start only from a stable reading. Cancel or ignore a result when the Echo, inventory, or patch data has changed since. Clear the old verdict as soon as the Echo changes.
- Show *next tune* and *full tuning* separately. Label sampled results, estimated EXP cost, and shortlist limits as [Echo tuning](../core/optimizer.md#echo-tuning) requires.
- Give missing fields, "no baseline", unsupported Resonators, and an open match their own short messages. Never show a guessed number.
- Work without network, account, or AI.
- Measure the time from stable reading to visible verdict and report it to SOLV, which needs it to set the draw count.

**Done when.**
- `replay_tuning_clip_updates_once_per_step` shows one settled verdict per step and none during a flash.
- `stale_result_is_discarded`, `verdict_clears_on_item_change`, and `pending_match_shows_no_verdict` pass.
- The pull request states the 95th percentile time and names the CPU.

**Not included.** Final limits between `KEEP`, `ROLL_NEXT`, and `TRASH`. SOLV owns that open question.

## DESK-19 · Add tray and hotkey controls

**Phase** 3 · **Size** M · **Needs** DESK-07, DESK-17

**Goal.** The player can control Watch Mode and the HUD while the main window is closed or the game is fullscreen.

**Do.**
- Add a tray menu with `tray-icon`: open wuwakit, start or stop Watch Mode, show or hide the HUD, and quit. The icon shows whether capture is running.
- Create the tray and hotkey managers on the main thread after GPUI's event loop has started. Forward their events into GPUI instead of polling.
- Set `QuitMode::Explicit`, so closing the main window keeps Watch Mode running. If the tray is unavailable, closing the window quits the app.
- Quit stops capture and finishes the current database write.
- Register one `global-hotkey` shortcut to show or hide the HUD. Report a shortcut that is already taken. It controls wuwakit only and never sends input to the game.
- On Linux, use the `ksni` feature of `tray-icon` without default features. It needs no GTK event loop. `global-hotkey` supports X11 only, so Wayland relies on the tray and main window.

**Done when.**
- Tests cover close with and without a tray, and quit during a write.
- The menu and shortcut are checked by hand on Windows and macOS, with the result in the pull request.

**Owner action.** Check the shortcut on Windows while the game is fullscreen.

## DESK-20 · Support the HUD on macOS

**Phase** 3 · **Size** M · **Needs** DESK-18, VIS-21

**Goal.** The HUD behaves on macOS as it does on Windows.

**Do.**
- Implement the `hud` trait. GPUI already makes a `PopUp` a non-activating panel that joins fullscreen spaces.
- GPUI does not expose click-through on macOS. Get the native view through `raw-window-handle` and set `ignoresMouseEvents` on its window.
- Follow the captured game window across displays and spaces.
- Explain the Screen Recording permission in the Watch view, including that macOS may require a restart of the app.

**Done when.**
- A macOS record covers windowed and fullscreen play: clicks reach the game, focus stays there, and captured frames contain no HUD pixels.
- Refusing the permission leaves the rest of the app usable.

## DESK-21 · Support the HUD on Linux

**Phase** 3 · **Size** L · **Needs** DESK-18, VIS-20

**Goal.** Know which Linux desktops can show the HUD, and support those. Everywhere else, the main window shows the advice.

**Do.**
- Start with a half-day check. Question: which of KDE Wayland, GNOME Wayland, X11, and SteamOS Game Mode can place a click-through window above the game?
- On Wayland, use GPUI's `WindowKind::LayerShell` with no keyboard interactivity, and `Window::set_input_region(Some(&[]))` for click-through. GPUI returns an error when the compositor lacks the protocol.
- On X11, GPUI's `set_input_region` does nothing. Set an empty input shape through the raw window handle.
- Wayland does not tell an app where other windows are. Anchor the HUD to a screen edge there.
- When the HUD is unavailable, show the same advice in the Watch view and say why.

**Done when.**
- A support table in the [scanner guide](../desktop/scanner.md#capture-targets) lists each tested desktop with version, session type, and result.
- A test proves that a missing protocol falls back to the main window without an error dialog.

**Owner action.** Provide a Linux PC or Steam Deck with the game for the live checks.
