# Build plan

[Project guide](README.md) · PDF pages 3, 4, 12, 13, 20, and 21

The first release should let a player click an Echo, see tuning advice, and find the same Echo in a browser. That is the end of Phase 3, using the small web app from Phase 2. Page 4 prioritizes that workflow over a manual rotation editor. For implementation, run the two checks below first, then follow the phase order on page 12.

## Before game math

1. Set up the [workspace](architecture.md#workspace-map). The thread suggests `bunx shadcn@latest init -t next --monorepo` for the web base. Check the generated paths against this repository. Add Convex, Better Auth, and the Cargo workspace. Add `fixtures/heavy/` to `.gitignore`.
2. **Browser check.** Export a trivial Rust `add(a, b)` through `wuwa-wasm`. Load it in the [worker](web/dashboard.md#solver-worker) under Next.js with Turbopack. Confirm that calling it with 2 and 3 returns 5 in development and a production build.
3. **Windows check.** Capture one real game frame while a transparent, always-on-top GPUI window is visible. Verify that clicks reach the game and focus stays there. Check the captured frame for overlay artifacts. Use the [desktop guide](desktop/scanner.md#overlay) if the window intercepts input.

Record the OS, graphics mode, build mode, and observed result for each applicable check in `docs/checks.md`. A successful cross-compile cannot demonstrate click-through behavior.

## Implementation order

The [tickets](tickets/README.md) split these phases into work items. Phase 3 checks team search and reimport natively and through `wuwa-wasm`, because their web views ship in Phase 4. The week ranges are Gemini's estimates. Use the exit checks to decide when to proceed.

| Phase | Deliverables in dependency order | Exit check |
| --- | --- | --- |
| 1 · Weeks 1 to 3 | [WOS and generated types](core/account.md), [patch data, ingestion route, and game-data bundle](backend/game-data.md), [damage fixture](desktop/fixtures.md#14-damage-values), [formulas, single-character search, tuning](core/optimizer.md), `wuwa-wasm` bindings for them | Augusta, Mortefi, and Verina give matching native and WASM results. Its calculated hits match the [recorded damage](core/optimizer.md#combat-math). A bad patch leaves the last usable data intact. |
| 2 · Weeks 4 to 6 | [Fixture items 1 to 11, recorded and labeled](desktop/fixtures.md), [scanner manifest with the icon-hash tool](backend/game-data.md#scanner-manifest), [Watch Mode and OCR](desktop/scanner.md), [main window](desktop/scanner.md#main-window), small web app with sign-in, [Devices page](web/dashboard.md#views-and-behavior), and read-only Echo list, [Convene, SQLite, device pairing and sync](backend/sync.md) | Replay a scan offline. Pair and revoke a device. Reconnect and retry the same batch. The browser subscription sees each item once. |
| 3 · Weeks 7 to 8 | [Live HUD](desktop/scanner.md#overlay), kits and scenarios for a second team the owner names, fixture items 12 and 13 with their aspect ratios and HDR, [multi-team search and farming](core/optimizer.md), [JSON converters](core/account.md#interchange) | Tuning advice waits for a stable frame. Two simultaneous squads never share a physical item. Export and reimport a known build. |
| 4 · Weeks 9 to 11 | [Dashboard and Abby cards](web/dashboard.md), [guide, cycle, and banner ingestion](backend/game-data.md), [planner](web/planner.md) | From one card, without the desktop app, get an endgame explanation for that build, with actions that need more data disabled. Exercise all four actions with a mock provider. Verify the dashboard still works without a key. |

## Development split

- **macOS** is the primary workstation. Develop the Rust core, worker, dashboard, Convex functions, ingestion, and OCR here. Replay [Windows fixtures](desktop/fixtures.md) locally.
- **Windows** needs Git, the MSVC Rust toolchain for `x86_64-pc-windows-msvc`, and Visual Studio Build Tools with **Desktop development with C++** and the Windows SDK. The thread suggests `winget install Rustlang.Rustup` for rustup.
- Use native Windows for live DX11 and DX12 capture, HDR surfaces, the overlay, and game log discovery. Remote editing and builds are optional. Launch the GUI in the player's interactive desktop session. WSL and a remote shell alone do not prove this behavior.
- Start Windows and Linux capture work first. Follow with macOS ScreenCaptureKit. Test each live backend separately from recorded frame replay.

Run CI builds on Windows, macOS, and Linux early. Local checks are the `verify-*` recipes in the root `justfile`. The Windows package ships in Phase 3. Linux and macOS packages follow in Phase 4, after live tests.
