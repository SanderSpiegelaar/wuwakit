# Native Rust Desktop Companion (`wuwakit-desktop`)

## GPUI & UI Conventions

- Depend only on `gpui-kit` for GPUI and component widgets. It re-exports both. Do not add separate `gpui` or `gpui-component` dependencies. Use these widgets and Lucide icons so desktop UI visually matches `apps/web`'s shadcn/ui design system. Always verify current GPUI entity/async/element signatures via `rust-docs-mcp` and the `gpui-kit` skill before writing new views.
- Bridge `tokio` async tasks (`reqwest` sync, `wuwakit-logs`) cleanly into GPUI's native executor—never block the GPUI UI thread with disk I/O, SQLite queries, or ONNX inference.

## Overlay, OS Boundaries & Security

- **Win32 click-through overlay:** Isolate `WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOACTIVATE` and `HWND` interop in a dedicated `#[cfg(target_os = "windows")]` module. Every `unsafe` block requires a `// SAFETY:` comment; workspace lints deny undocumented `unsafe`.
- **Secrets:** Persist device sync tokens exclusively via the `keyring` crate. If a desktop planner is added later, store its BYOK keys only in `keyring`. `WUWAKIT_DEV_SYNC_TOKEN` is allowed only behind `#[cfg(debug_assertions)]`.
- **Local persistence:** Write incremental scanned diffs to local SQLite (`rusqlite`) first, then flush debounced batches (500 ms) to `WUWAKIT_SYNC_BASE_URL` with exponential backoff. Never drop local scans if offline.

## Verification

- UI/state logic: Write and run headless `#[gpui_kit::test]` tests (`TestAppContext` / `VisualTestContext`) via `cargo nextest run -p wuwakit-desktop`.
- macOS-to-Windows safety check: Whenever editing `#[cfg(target_os = "windows")]` code on macOS, run `just verify-win-compile` so Windows builds never silently break.
