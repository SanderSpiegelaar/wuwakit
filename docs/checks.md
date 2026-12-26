# Verification checks

## Browser

After `bun install`, run `bun run --cwd apps/web playwright install chromium --only-shell` once. Run `just verify-e2e` from the repository root. Playwright needs ports 13000 and 18787 free and stops each server after its test. No Cloudflare login or deployment is needed.

On 2026-12-26, Chromium headless shell 161.0.8219.4 on macOS arm64 passed both checks in 12.1 seconds including the builds.

| Next.js 16.5.3 mode | WASM response | Check solver | Console and page errors |
| --- | --- | --- | --- |
| Turbopack development | 200 | `2 + 3 = 5` | None |
| Turbopack production via OpenNext 1.21.2 local Workers preview | 200 | `2 + 3 = 5` | None |

Temporarily renaming the generated WASM asset in the preview build made the status assertion fail with HTTP 404.

After the build, run `bun run --cwd apps/web wrangler check startup --outfile .open-next/startup.cpuprofile`. Wrangler 4.177.0 reported a 4,256.01 KiB uncompressed Worker and a 48.4 ms local startup profile window (17.7 ms active). These are below 64 MiB and one second locally. Cloudflare measures startup separately at deployment.
