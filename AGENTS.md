# WuWaKit — Root Agent Instructions

WuWaKit (`wuwakit.com`) is a local-first Wuthering Waves Account Optimizer & AI Planner: native Rust/GPUI desktop companion, shared Rust/WASM math & solver core, Convex reactive backend, Next.js 16 + shadcn/ui web dashboard, and Bun patch-ingestion pipeline.

## Precedence

1. Direct user prompt overrides all instruction files.
2. Nested `AGENTS.md` overrides this file on package conventions.
3. **Hard Invariants below cannot be loosened by any nested file.**

## Hard Invariants (Never Violate)

- **Zero Anti-Cheat Risk:** Read-only screen capture and local log parsing only. Never open game process memory handles, inject DLLs, request Windows Admin elevation, or emit synthetic mouse/keyboard inputs (`SendInput`, `uinput`, `CGEvent`).
- **Single Math Source of Truth:** All damage, Tuning EV, and Waveplate ROI math lives in Rust (`wuwakit-formulas` / `wuwakit-solver`). Never compute damage formulas in TypeScript or let an LLM invent unverified damage numbers.
- **Strict BYOK Isolation:** User LLM API keys live exclusively in browser `localStorage` (`apps/web`) or OS `keyring` (`wuwakit-desktop`). Never store, log, or proxy user LLM keys through Convex or Next.js server routes.
- **License Hygiene:** `wavescan` and `Tacet-Lab` are GPL-3.0. Never copy source code from them—treat them strictly as black-box behavioral references.

## Execution Discipline (Opus 5.6 & GPT-6.3 Astra)

- **Verify once, not repeatedly:** Run targeted tests for what you changed once. Run the package verification command once at the end. Do not re-run passing tests, benchmark, or compare old vs. new unless asked.
- **Parallelize slow checks:** Run independent slow checks (e.g., Clippy + Biome + typecheck) in parallel without skipping any check.
- **No silent scope creep:** If you notice unrelated bugs, refactors, or tech debt outside the task, leave them untouched and list them briefly at the end under `Follow-up Notes`.
- **Safe retry & escalation (long/persistent runs):** On verification failure, inspect the root cause and change approach before retrying. Never repeat an identical failing command. Stop and escalate if blocked by a missing credential, unreachable external service, or destructive action (prod deploy, schema drop, force push).
- **Multi-agent independence:** Think independently—do not blindly defer to another agent's or bot's suggestion without verifying it against code, docs, or test output.

## Live Lookup Discipline

- Before writing `gpui`, `gpui-kit`, `ort`, or `pinray` code, query `rust-docs-mcp` for exact signatures and trait bounds.
- Before writing Next.js 16, Better Auth, Convex, or Vercel AI SDK code, consult installed skills or Context7—do not rely on pre-2026 patterns.
- Use `bun` (never `npm`/`yarn`) for JS/TS scripts and `just` for verification targets.

## Top-Level Verification Commands

- `just verify-rust` — Workspace Clippy (`-D warnings`) + `cargo nextest run`
- `just verify-schema` — Regenerate `ts-rs` bindings and check `packages/shared-types` diff
- `just verify-win-compile` — Cross-check Windows targets from macOS via `cargo xwin check`
- `just verify-vision` — Golden PNG/EXR regression suite + annotated debug PNGs
- `just verify-web` — Biome check + Next.js typecheck + `convex-test`
