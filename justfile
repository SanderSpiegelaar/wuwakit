set shell := ["sh", "-eu", "-c"]
set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

# CI sets this to `mbx`, which caches compiler work.
cargo := env("CARGO_CMD", "cargo")

# List available recipes when running bare `just`
default:
    @just --list

# Fast Rust lint + test loop
verify-rust:
    cargo fmt --all --check
    {{cargo}} clippy --locked --workspace --all-targets -- -D warnings
    {{cargo}} nextest run --locked --workspace

# Cross-check Windows-only capture & overlay code from macOS
verify-win-compile:
    cargo xwin check --locked --all-targets -p wuwakit-desktop -p wuwakit-vision -p wuwakit-logs --target x86_64-pc-windows-msvc

# Regenerate TypeScript types from wuwakit-schema and fail if uncommitted drift exists
verify-schema:
    cargo test --locked -p wuwakit-schema --no-run
    rm packages/shared-types/src/generated/*.ts
    cargo test --locked -p wuwakit-schema export_bindings
    git add --intent-to-add --ignore-removal packages/shared-types
    git diff --exit-code packages/shared-types

# Build WASM package for apps/web Web Worker
verify-wasm:
    wasm-pack build crates/wuwa-wasm --target web --release --features parity --locked
    node --test crates/wuwa-wasm/tests/session.test.mjs

# Exercise the solver in Turbopack development and local Cloudflare Workers
verify-e2e: verify-wasm
    bun run --cwd apps/web e2e

# Replay golden stills with overlays. Set OCR_MODEL to include the model-backed tests.
# Builds the whole workspace so that it reuses the verify-rust build.
verify-vision $VISION_DEBUG="1":
    {{cargo}} nextest run --locked --workspace -E 'package(wuwakit-vision)' --success-output immediate {{if env("OCR_MODEL", "") != "" { "--run-ignored all" } else { "" }}}

# Lint, typecheck, and test Next.js + Convex
verify-web: verify-wasm
    bunx ultracite check
    bun run typecheck
    bun run test

# Run the local CI suite on committed HEAD (macOS). CI covers Linux. Use --linux to add it in Docker.
verify-ci flag="":
    @python3 scripts/verify-ci.py {{quote(flag)}}

# Refresh the shared native and WASM solver expectations
regenerate-parity:
    cargo run -p wuwakit-wasm --features parity --example regenerate-parity
