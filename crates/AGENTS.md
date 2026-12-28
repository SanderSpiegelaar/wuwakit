# Rust Workspace Core (`wuwakit-schema`, `wuwakit-formulas`, `wuwakit-solver`, `wuwakit-wasm`)

## Architecture & Contracts

- **`wuwakit-schema` owns all cross-boundary types.** Whenever you change a serialized struct (`EchoItem`, `ResonatorState`, `AccountDiagnostic`, solver payloads), run `just verify-schema` to regenerate `packages/shared-types` via `ts-rs` and commit the updated `.ts` files in the same diff.
- **Formula parity:** Write tests before implementing each formula. For every supported Resonator, check single hits recorded in game within 1 point of the displayed whole number. Check expected critical damage and scenario DPS against hand-worked examples. Native and WASM results must agree within `1e-4` relative error. Wuthering Tools code and fixtures may be reused with attribution, as extra cases beside the recorded hits.
- **Allocation-free hot loops:** Keep inner solver loops free of heap allocations (fixed five-slot arrays, `FxHashMap`, pre-filtered Pareto frontiers). Do not allocate strings inside per-combination evaluation.
- **WASM parity without SharedArrayBuffer:** Gate `rayon` parallelism strictly behind `#[cfg(not(target_arch = "wasm32"))]`. Never introduce browser dependencies that require COOP/COEP headers on `wuwakit.com`.
- **Minimize JS-WASM chatter:** Keep solver loops inside Rust; load bulk inputs once per request and allow bounded chunk calls through `wasm-bindgen` in the browser.

## Verification

- While editing: `just check <crate>` with `schema`, `formulas`, `solver`, `logs` or `wasm`. It runs [Blaze](https://github.com/indexable-inc/blaze), about 4 times faster than `cargo check`, and falls back to Cargo. It covers library code only, not tests or lints.
- Do not use `blaze test` or `blaze build`. Blaze 0.20261222.2 cannot build our tests, because they include fixtures from outside the crate.
- Targeted crate test: `cargo nextest run -p <crate>`
- WASM build check (when touching `wuwakit-wasm` or shared crates): `wasm-pack build crates/wuwa-wasm --target web --release`
- Workspace gate (once at end): `just verify-rust` and (if structs changed) `just verify-schema`.
