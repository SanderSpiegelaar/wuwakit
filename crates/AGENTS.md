# Rust Workspace Core (`wuwakit-schema`, `wuwakit-formulas`, `wuwakit-solver`, `wuwakit-wasm`)

## Architecture & Contracts

- **`wuwakit-schema` owns all cross-boundary types.** Whenever you change a serialized struct (`EchoItem`, `ResonatorState`, `AccountDiagnostic`, solver payloads), run `just verify-schema` to regenerate `packages/shared-types` via `ts-rs` and commit the updated `.ts` files in the same diff.
- **Formula parity oracle:** Every Resonator kit, Tune Break/Concord mechanic, and negative-status formula in `wuwakit-formulas` must pass unit tests against the `@wutheringtools/formulas` fixtures within `1e-4` floating-point tolerance. Port tests first before implementing new formulas.
- **Allocation-free hot loops:** Keep inner solver loops free of heap allocations (`SmallVec<[StatRoll; 5]>`, `FxHashMap`, pre-filtered Pareto frontiers). Do not allocate strings inside per-combination evaluation.
- **WASM parity without SharedArrayBuffer:** Gate `rayon` parallelism strictly behind `#[cfg(not(target_arch = "wasm32"))]`. Never introduce browser dependencies that require COOP/COEP headers on `wuwakit.com`.
- **Minimize JS-WASM chatter:** Keep solver loops inside Rust; cross the `wasm-bindgen` boundary once per optimization request with bulk payloads.

## Verification

- Targeted crate test: `cargo nextest run -p <crate>`
- WASM build check (when touching `wuwakit-wasm` or shared crates): `wasm-pack build crates/wuwakit-wasm --target web --release`
- Workspace gate (once at end): `just verify-rust` and (if structs changed) `just verify-schema`.
