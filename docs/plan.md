# Build plan

[Project guide](README.md) · PDF pages 3, 4, 12, 13, 20, and 21

The first release should let a player click an Echo, see tuning advice, and find the same Echo in a browser. Page 4 prioritizes that workflow over a manual rotation editor. For implementation, run the two checks below first, then follow the phase order on page 12.

## Before game math

1. Set up the [workspace](architecture.md#workspace-map). The thread suggests `bunx shadcn@latest init -t next --monorepo` for the web base. Check the generated paths against this repository. Add Convex, Better Auth, and the Cargo workspace.
2. **Browser check.** Export a trivial Rust `add(a, b)` through `wuwa-wasm`. Load it in the [worker](web/dashboard.md#solver-worker) under Next.js with Turbopack. Confirm that calling it with 2 and 3 returns 5 in development and a production build.
3. **Windows check.** Capture one real game frame while a transparent, always-on-top GPUI window is visible. Verify that clicks reach the game and focus stays there. Check the captured frame for overlay artifacts. Use the [desktop guide](desktop/scanner.md#overlay) if the window intercepts input.

Record the OS, graphics mode, build mode, and observed result for each applicable check. A successful cross-compile cannot demonstrate click-through behavior.

## Implementation order

The week ranges are Gemini's estimates. Use the exit checks to decide when to proceed.

| Phase | Deliverables in dependency order | Exit check |
| --- | --- | --- |
| 1 · Weeks 1 to 3 | [WOS and generated types](core/account.md), [patch data and scanner manifest](backend/game-data.md), [formulas, single-character search, tuning](core/optimizer.md) | A known account gives matching native and WASM results. Formula fixtures meet the tolerance. A bad patch leaves the last usable data intact. |
| 2 · Weeks 4 to 6 | [Watch Mode and OCR](desktop/scanner.md), [Convene, SQLite, device pairing and sync](backend/sync.md) | Replay a scan offline. Reconnect and retry the same batch. The browser subscription sees each item once. |
| 3 · Weeks 7 to 8 | [Live HUD](desktop/scanner.md#overlay), [multi-team search and farming](core/optimizer.md), [JSON converters](core/account.md#interchange) | Tuning advice waits for a stable frame. Two simultaneous squads never share a physical item. Export and reimport a known build. |
| 4 · Weeks 9 to 11 | [Dashboard and Abby cards](web/dashboard.md), [guide ingestion](backend/game-data.md), [planner](web/planner.md) | Complete a plan from a card without desktop access. Exercise all four actions with a mock provider. Verify the dashboard still works without a key. |

## Development split

- **macOS** is the primary workstation. Develop the Rust core, worker, dashboard, Convex functions, ingestion, and OCR here. Replay [Windows fixtures](desktop/fixtures.md) locally.
- **Windows** needs Git, the MSVC Rust toolchain for `x86_64-pc-windows-msvc`, and Visual Studio Build Tools with **Desktop development with C++** and the Windows SDK. The thread suggests `winget install Rustlang.Rustup` for rustup.
- Use native Windows for live DX11 and DX12 capture, HDR surfaces, the overlay, and game log discovery. Remote editing and builds are optional. Launch the GUI in the player's interactive desktop session. WSL and a remote shell alone do not prove this behavior.
- Start Windows and Linux capture work first. Follow with macOS ScreenCaptureKit. Test each live backend separately from recorded frame replay.

Run CI builds on Windows, macOS, and Linux early. Proposed local tasks are `just codegen`, `just wasm`, and `just test-vision`. Define them before using them. Packaging with cargo-dist or native installers comes later.
