set shell := ["sh", "-eu", "-c"]
set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

# List available recipes when running bare `just`
default:
    @just --list

# Fast Rust lint + test loop
verify-rust:
    cargo clippy --workspace --all-targets -- -D warnings
    cargo nextest run --workspace

# Cross-check Windows-only capture & overlay code from macOS
verify-win-compile:
    cargo xwin check -p wuwakit-desktop -p wuwakit-vision --target x86_64-pc-windows-msvc

# Regenerate TypeScript types from wuwakit-schema and fail if uncommitted drift exists
verify-schema:
    cargo test -p wuwakit-schema export_bindings
    git diff --exit-code packages/shared-types

# Build WASM package for apps/web Web Worker
verify-wasm:
    wasm-pack build crates/wuwakit-wasm --target web --release

# Run golden PNG/EXR OCR suite and dump annotated debug overlays on failure
verify-vision:
    cargo nextest run -p wuwakit-vision --features debug-artifacts

# Lint, typecheck, and test Next.js + Convex
verify-web:
    bunx biome check apps/web convex packages
    bun run --cwd apps/web typecheck
    bunx convex test

# Full pre-PR verification gate
verify-all: verify-rust verify-schema verify-web
