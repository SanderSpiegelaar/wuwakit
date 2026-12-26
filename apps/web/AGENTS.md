# Web Dashboard & BYOK AI Planner (`apps/web/`)

## Framework & UI Rules

- **Next.js 16 + React 19 + Tailwind v4:** Use Server Components and explicit `"use cache"` only for public/shared game metadata pages. Keep reactive user dashboards as Client Components subscribed to Convex.
- **shadcn/ui:** Use the `shadcn` MCP to inspect/add primitives into `packages/ui`. Virtualize any Echo table rendering >50 rows (`@tanstack/react-table` + `@tanstack/react-virtual`).
- **State split:** Shareable optimizer filters/squads live in URL state (`nuqs`); ephemeral solver state and BYOK settings live in `@effect/atom-react` atoms. BYOK keys persist only in `localStorage` key `wuwakit_byok_v1`.

## Effect & Cloudflare Workers

- Use Effect 4 for async work, typed errors, services, and `Schema` validation. Keep React components plain: they read atoms or call a hook, and never build a runtime themselves.
- If you need to learn more about particular Effect apis and concepts that the guide doesn't cover, search through the source code in `node_modules/effect/src`.
- Before writing any Effect code, first read `node_modules/effect/AGENTS.md` **completely**, and follow the links in the file when required.
- The app deploys to Cloudflare Workers through `@opennextjs/cloudflare`. Do not use vinext or `@cloudflare/next-on-pages`. Stay on the Node.js runtime: never export `runtime = "edge"`. Avoid `proxy.ts`, because the adapter supports it only experimentally.

## WASM Web Worker & Turbopack

- Load `wuwakit-wasm` exclusively inside a dedicated Web Worker (`src/workers/solver.worker.ts`) wrapped with `comlink`.
- Reference the `.wasm` asset via explicit static `new URL(...)` or `/wasm/` (served from `apps/web/public/wasm/`) so Next.js 16 Turbopack never chokes on implicit workspace `.wasm` imports.

## BYOK AI Planner Contract

- Store provider config strictly in browser `localStorage` under `wuwakit_byok_v1`.
- Stream directly from the browser using Vercel AI SDK (`ai`) providers (OpenRouter default; OpenAI, Gemini, Anthropic with `anthropic-dangerous-direct-browser-access: true`).
- **Grounded prompts only:** Always execute `wuwakit-wasm` first to generate the compact `AccountDiagnostic` JSON, combine it with relevant Convex `metaGuides` + `endgameCycles` + `banners`, and require the model to return diagnostic field references for calculated values. The client fills in the numbers, units, and corresponding Resonator or squad.

## Verification

- Static gate: `bunx ultracite check apps/web packages` and `bun run --cwd apps/web typecheck`.
- Runtime gate: Verify touched routes with `next-dev-loop` (`agent-browser`) for zero console/hydration errors and clean WASM Worker startup. For BYOK changes, verify in network logs/Playwright that the API key never appears in any request to Convex or Next.js routes.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

Read `.agents/skills/e2e/SKILL.md` before writing or running `tests/*.e2e.ts`.
