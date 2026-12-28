set shell := ["sh", "-eu", "-c"]
set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

# List available recipes when running bare `just`
default:
    @just --list

# Type-check one crate while editing, e.g. `just check solver`. Uses Blaze where it works, else Cargo
[unix]
[positional-arguments]
[script('sh')]
check crate:
    set -eu
    PATH="$PATH:${HOME:-}/.blaze/bin"
    case "$1" in desktop | vision) ;; *)
        if command -v blaze > /dev/null; then
            code=0
            blaze check "crates/wuwa-$1" || code=$?
            # 2 means that Blaze met code it does not support yet.
            [ "$code" = 2 ] || exit "$code"
            echo "Blaze could not check everything. Running cargo check."
        fi ;;
    esac
    cargo check --locked -p "wuwakit-$1"

# Type-check one crate while editing. Blaze has no Windows release yet
[windows]
check crate:
    cargo check --locked -p {{quote("wuwakit-" + crate)}}

# Fast Rust lint + test loop
verify-rust:
    cargo fmt --all --check
    cargo clippy --locked --workspace --all-targets -- -D warnings
    cargo nextest run --locked --workspace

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
verify-vision:
    cargo nextest run --locked -p wuwakit-vision --features debug-artifacts --success-output immediate {{if env("OCR_MODEL", "") != "" { "--run-ignored all" } else { "" }}}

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

# Wait for GitHub runs and stop at the first failed job
[positional-arguments]
[script('bash')]
watch-ci +runs:
    bash scripts/watch-ci.sh "$@"
