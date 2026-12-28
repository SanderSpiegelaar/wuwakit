# WuWaKit — Root Agent Instructions

WuWaKit (`wuwakit.com`) is a local-first Wuthering Waves Account Optimizer & AI Planner: native Rust/GPUI desktop companion, shared Rust/WASM math & solver core, Convex reactive backend, Next.js 16 + shadcn/ui web dashboard, and Bun patch-ingestion pipeline.

## Precedence

1. Direct user prompt overrides all instruction files.
2. Nested `AGENTS.md` overrides this file on package conventions.
3. **Hard Invariants below cannot be loosened by any nested file.**

## Hard Invariants (Never Violate)

- **Read-Only Game Interaction:** We make no guarantee about anti-cheat enforcement. Read-only screen capture and local log parsing only. Never open game process memory handles, inject DLLs, request Windows Admin elevation, or emit synthetic mouse/keyboard inputs (`SendInput`, `uinput`, `CGEvent`).
- **Single Math Source of Truth:** All damage, Tuning EV, and Waveplate ROI math lives in Rust (`wuwakit-formulas` / `wuwakit-solver`). Never compute damage formulas in TypeScript or let an LLM invent unverified damage numbers.
- **Strict BYOK Isolation:** User LLM API keys live exclusively in browser `localStorage` (`apps/web`) or OS `keyring` (`wuwakit-desktop`). The first version has no desktop planner. The keyring rule applies if one is added later. Never store, log, or proxy user LLM keys through Convex or Next.js server routes.
- **License Hygiene:** WuWaKit is GPL-3.0. Code and test fixtures from `wuthering-waves-optimizer` (Wuthering Tools, GPL-3.0) may be reused if you follow `docs/backend/game-data.md` "Reusing GPL code". Never copy source code from `wavescan` or `Tacet-Lab`—treat them strictly as black-box behavioral references. Never copy code from a repository without a compatible licence.

## Execution Discipline (Opus 5.6 & GPT-6.3 Astra)

- **Verify once, not repeatedly:** Run targeted tests for what you changed once. Run the package verification command once at the end. Do not re-run passing tests, benchmark, or compare old vs. new unless asked.
- **Parallelize slow checks:** Run independent slow checks (e.g., Clippy + Biome + typecheck) in parallel without skipping any check.
- **No silent scope creep:** If you notice unrelated bugs, refactors, or tech debt outside the task, leave them untouched and list them briefly at the end under `Follow-up Notes`.
- **Safe retry & escalation (long/persistent runs):** On verification failure, inspect the root cause and change approach before retrying. Never repeat an identical failing command. Stop and escalate if blocked by a missing credential, unreachable external service, or destructive action (prod deploy, schema drop, force push).
- **Multi-agent independence:** Think independently—do not blindly defer to another agent's or bot's suggestion without verifying it against code, docs, or test output.

## Live Lookup Discipline

- Before writing `gpui`, `gpui-kit`, `ort`, or `pinray` code, query `rust-docs-mcp` for exact signatures and trait bounds.
- TypeScript in `apps/web` and `scripts/ingest` uses Effect 4. See `docs/architecture.md` "Effect". Check exact names in the installed package or Context7 (`/websites/effect_website_v4`): Effect 3 examples do not compile.
- Before writing Next.js 16, Better Auth, Convex, or Vercel AI SDK code, consult installed skills or Context7—do not rely on pre-2026 patterns.
- SpannerCG for this project runs on the local Spanner Omni container `spannercg-omni`. In Antigravity, use the MCP server `spannercg-omni`: its `spannercg` server reads another database. In a shell, set `SPANNERCG_SPANNER_BACKEND=omni`. After a merge into `main`, run `spannercg sync` there.
- Use `bun` (never `npm`/`yarn`) for JS/TS scripts and `just` for verification targets.

## Files Outside Git

Never run `find` on `/`, `~`, `/tmp` or `/private/tmp`. These scans took up to nine minutes. Look here first. If a file is missing, follow the document named below or ask.

- `dist/`, `scripts/ingest/.cache/` and `.env` files are normally only in the main checkout, not in worktrees. Its path is the first line of `git worktree list`.
- Game data and icons: `dist/<version>/`. The current version is `version` in `scripts/ingest/patch.json`.
- Pinned game tables: `scripts/ingest/.cache/<commit>/BinData/`. The commit is `arikatsu` in `scripts/ingest/patch.json`.
- OCR model on macOS: `~/Library/Caches/wuwakit-ci/en-pp-ocrv5.onnx`, written by `just verify-ci`. Otherwise download it as described in `scripts/ingest/PUBLISH.md`.

## Top-Level Verification Commands

- Before a push, run only the targeted tests for your change. CI does the full check once per wave. Run `just verify-ci` on the Mac only when CI is unavailable or the user asks: it uses every core for 2–5 minutes. It checks committed HEAD in disposable clones, so commit edits first. Windows is compile-only. `just verify-ci --linux` adds Ubuntu 24.04 arm64 in Docker.
- CI runs on GitHub's Linux, Windows and macOS runners, which are free for this public repository. Never add a self-hosted runner: a fork's pull request could run code on it. Put `[skip ci]` in the head commit of intermediate pushes. Start a run on a branch with `gh workflow run ci.yml --ref <branch>`.

- `just check <crate>` — Quick type check with Blaze after each Rust edit, instead of `cargo check`. It does not replace the checks below
- `just verify-rust` — rustfmt check + workspace Clippy (`-D warnings`) + `cargo nextest run`
- `just verify-schema` — Regenerate `ts-rs` bindings and check `packages/shared-types` diff
- `just verify-win-compile` — Cross-check Windows targets from macOS via `cargo xwin check`
- `just verify-vision` — Golden PNG/EXR regression suite + annotated debug PNGs
- `just verify-web` — WASM build + `bunx ultracite check` (Biome) + typecheck + Vitest (including `convex-test`)
- `just watch-ci <run-id>...` — Wait for GitHub runs and stop at the first failed job. Use it instead of `gh run watch` or a polling loop

<!-- BEGIN:ultracite-agent-rules -->
- Run `bunx ultracite fix` on changed files, then `bunx ultracite check`.
<!-- END:ultracite-agent-rules -->
