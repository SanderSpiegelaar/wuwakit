# Architecture and workspace

[Project guide](README.md) · PDF pages 6, 18 to 21

The desktop and browser share the account model and calculation code. Convex stores normalized data and distributes changes. Each client owns its presentation and runs calculations locally.

## Workspace map

These are intended paths, relative to the repository root. Start a change in the component that owns the behavior.

| Path | Owns | Contract |
| --- | --- | --- |
| `crates/wuwa-schema/` | Versioned Rust types, Serde, validation, JSON converters, TypeScript export with `ts-rs` | [Account model](core/account.md) |
| `packages/shared-types/` | Generated TypeScript for web, ingestion, and Convex | Regenerate after Rust changes. Avoid hand edits. |
| `crates/wuwa-formulas/` | Pure combat calculations, conditional buffs, status effects | [Combat rules](core/optimizer.md#combat-math) |
| `crates/wuwa-solver/` | Loadouts, tuning probabilities, upgrade ranking, Convene pity | [Search and scoring](core/optimizer.md) |
| `crates/wuwa-wasm/` | Browser bindings for the solver, validation, and converters | [Worker boundary](web/dashboard.md#solver-worker) |
| `crates/wuwa-vision/` | Frame capture, normalization, recognition | [Watch Mode](desktop/scanner.md) |
| `crates/wuwa-logs/` | Local log parsing and fetching Convene history | [Convene import](backend/sync.md#convene-history) |
| `crates/wuwa-desktop/` | Native GPUI windows, tray, SQLite, and sync queue | [Overlay](desktop/scanner.md#overlay) and [persistence](backend/sync.md) |
| `convex/` | Auth, tables, HTTP actions, mutations, reactive queries | [Sync API](backend/sync.md#http-contract) and [game tables](backend/game-data.md#convex-tables) |
| `scripts/ingest/` | Versioned game data and asset processing | [Patch pipeline](backend/game-data.md) |
| `apps/web/` | Next.js App Router, React, dashboard, importers, AI client | [Web dashboard](web/dashboard.md) and [planner](web/planner.md) |
| `packages/ui/` | Shared web components from shadcn/ui | Match the GPUI controls, icons, and dark theme visually. |
| `fixtures/` | Labeled images and local replay media | [Capture checklist](desktop/fixtures.md) |

## Data ownership

1. Ingestion validates patch data and publishes versioned metadata to Convex. The asset store holds icon templates, models, and the [game-data bundle](backend/game-data.md#game-data-bundle). Both clients calculate from the same bundle version.
2. The desktop reads visible panels and saves accepted observations in SQLite. The overlay consumes local results. A paired device queues normalized changes for Convex.
3. The web client subscribes to the signed-in user's records. Browser imports use the same Rust validation through `wuwa-wasm`. The worker recomputes affected results.
4. Only when the player requests advice does the planner combine calculations, cycle data, and relevant guides. It sends a compact diagnostic directly to the selected provider.

## Tooling proposed in the thread

| Area | Starting point |
| --- | --- |
| Native app | `gpui-kit`, which pins GPUI and includes the `gpui-component` widgets. Use platform APIs for input passthrough. |
| Rust workspace | Root `Cargo.toml`, Cargo, cargo-nextest, rustfmt, Clippy, and a `justfile` for cross-workspace tasks |
| Web workspace | Bun workspaces, Turborepo, Biome, Next.js 16, React 19, Tailwind CSS 4, shadcn/ui, Lucide |
| Delivery | GitHub Actions for builds and scheduled ingestion. Cloudflare R2 behind a CDN for assets and model downloads. Cloudflare Workers host the web app through [OpenNext](https://opennext.js.org/cloudflare), not vinext. GitHub Actions deploys it, and Cloudflare Access keeps it behind a login until the [source offer](backend/game-data.md#reusing-gpl-code) is in place. |
| TypeScript logic | [Effect 4](https://effect.website) in `apps/web` and `scripts/ingest` |

Pages 18 and 19 suggest `gpui-kit` v1, `ort` 2.0.0-rc.15 with ONNX Runtime 1.31, `wasm-pack` 0.15.2, Next.js 16.5.x, and React 19.2. The `gpui-kit`, `ort`, `wasm-pack`, and Next.js versions are published. Whether they work together is untested. Check compatibility before pinning them. The [first two checks](plan.md#before-game-math) exercise the worker and overlay.

### Effect

**Confirmed.** `apps/web` and `scripts/ingest` use Effect 4 for async work, typed errors, services, configuration, and validation.

- `Schema` replaces Zod. The AI SDK still installs Zod for itself. [WEB-26](tickets/web.md) proves that it accepts our Effect schemas.
- `@effect/atom-react` replaces Zustand. Its hooks are marked unstable in 4.2, so pin the exact version and keep them out of `packages/ui`.
- React components stay plain. Each app has one `ManagedRuntime`, and services such as the solver client, bundle loader, and AI provider are layers in it.
- Convex functions keep Convex validators and plain `async` handlers, because Convex generates its types from them.
- [`@effect/tsgo`](https://github.com/Effect-TS/tsgo) adds Effect checks to `tsc` and the editor, such as an Effect that is created but never run. `bun install` patches the local TypeScript. Update `typescript` only to a version that `@effect/tsgo` supports.
- Generated types in `packages/shared-types` stay as they are. A test checks that each schema matches its generated type.
