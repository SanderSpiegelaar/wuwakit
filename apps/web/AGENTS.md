# Web Dashboard & BYOK AI Planner (`apps/web/`)

## Framework & UI Rules

- **Next.js 16 + React 19 + Tailwind v4:** Use Server Components and explicit `"use cache"` only for public/shared game metadata pages. Keep reactive user dashboards as Client Components subscribed to Convex.
- **shadcn/ui:** Use the `shadcn` MCP to inspect/add primitives into `packages/ui`. Virtualize any Echo table rendering >50 rows (`@tanstack/react-table` + `@tanstack/react-virtual`).
- **State split:** Shareable optimizer filters/squads live in URL state (`nuqs`); ephemeral solver state and BYOK settings live in `zustand`.

## WASM Web Worker & Turbopack

- Load `wuwakit-wasm` exclusively inside a dedicated Web Worker (`src/workers/solver.worker.ts`) wrapped with `comlink`.
- Reference the `.wasm` asset via explicit static `new URL(...)` or `/public/wasm/` so Next.js 16 Turbopack never chokes on implicit workspace `.wasm` imports.

## BYOK AI Planner Contract

- Store provider config strictly in browser `localStorage` under `wuwakit_byok_v1` (with an optional `sessionStorage` mode).
- Stream directly from the browser using Vercel AI SDK (`ai`) providers (OpenRouter default; OpenAI, Gemini, Anthropic with `anthropic-dangerous-direct-browser-access: true`).
- **Grounded prompts only:** Always execute `wuwakit-wasm` first to generate the compact `AccountDiagnostic` JSON, combine it with relevant Convex `metaGuides` + `endgameCycles`, and instruct the LLM to cite exact diagnostic numbers and never invent uncomputed DPS gains.

## Verification

- Static gate: `bunx biome check apps/web packages` and `bun run --cwd apps/web typecheck`.
- Runtime gate: Verify touched routes with `next-dev-loop` (`agent-browser`) for zero console/hydration errors and clean WASM Worker startup. For BYOK changes, verify in network logs/Playwright that the API key never appears in any request to Convex or Next.js routes.
