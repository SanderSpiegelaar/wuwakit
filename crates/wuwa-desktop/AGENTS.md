# Native Rust Desktop Companion (`wuwakit-desktop`)

## GPUI & UI Conventions

- Use `gpui-kit` / `gpui-component` widgets and Lucide icons so desktop UI visually matches `apps/web`'s shadcn/ui design system. Always verify current GPUI entity/async/element signatures via `rust-docs-mcp` and the `gpui-kit` skill before writing new views.
- Bridge `tokio` async tasks (`reqwest` sync, `wuwakit-logs`) cleanly into GPUI's native executor—never block the GPUI UI thread with disk I/O, SQLite queries, or ONNX inference.

## Overlay, OS Boundaries & Security

- **Win32 click-through overlay:** Isolate `WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOACTIVATE` and `HWND` interop in a dedicated `#[cfg(target_os = "windows")]` module. Every `unsafe` block requires a `// SAFETY:` comment; workspace lints deny undocumented `unsafe`.
- **Secrets:** Persist device sync tokens and optional desktop BYOK keys exclusively via the `keyring` crate. `WUWAKIT_DEV_SYNC_TOKEN` is allowed only behind `#[cfg(debug_assertions)]`.
- **Local persistence:** Write incremental scanned diffs to local SQLite (`rusqlite`) first, then flush debounced batches (500 ms) to `WUWAKIT_SYNC_BASE_URL` with exponential backoff. Never drop local scans if offline.

## Verification

- UI/state logic: Write and run headless `#[gpui::test]` tests (`TestAppContext` / `VisualTestContext`) via `cargo nextest run -p wuwakit-desktop`.
- macOS-to-Windows safety check: Whenever editing `#[cfg(target_os = "windows")]` code on macOS, run `just verify-win-compile` so Windows builds never silently break.
