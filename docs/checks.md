# Verification checks

## CI

Require the `required` check from [CI](../.github/workflows/ci.yml) in branch protection. All jobs run on GitHub's runners, which are free for this public repository. Every pull request runs schema, web and browser checks. Rust inputs also trigger the Rust and vision checks on Linux, Windows and macOS. Pushes to `main` run all of these. Start a run on another branch with `gh workflow run ci.yml --ref <branch>`. A new run cancels the previous one for the same branch or pull request. A re-run cancels nothing.

CI uses the committed Convex bindings and test-provided configuration. It needs no deployment, login or local environment file. Vision tests validate labels and report LFS pointers as missing media. Full image decoding requires a local LFS checkout.

## Browser

After `bun install`, run `bun run --cwd apps/web playwright install chromium --only-shell` once. Run `just verify-e2e` from the repository root. The Workers preview runs every spec except planner acceptance. Turbopack development runs only `solver`, `navigation` and `game-data`, which cover WASM loading and hydration. Playwright needs ports 13000 and 18787 free and stops each server after its suite. No Cloudflare login or deployment is needed.

On 2026-12-26, Chromium headless shell 161.0.8219.4 on macOS arm64 passed both checks in 12.1 seconds including the builds.

The planner acceptance spec runs separately, because it needs a real local Convex backend. After `just verify-wasm`, run `CONVEX_BACKEND=<path to convex-local-backend> python3 scripts/planner-acceptance.py`. The script uses throwaway data and secrets, listens only on 127.0.0.1 (ports 13320 to 13322), and stops its servers. It does not cover endgame advice, which stays disabled until an active cycle is loaded.

| Next.js 16.5.3 mode | WASM response | Check solver | Console and page errors |
| --- | --- | --- | --- |
| Turbopack development | 200 | `2 + 3 = 5` | None |
| Turbopack production via OpenNext 1.21.2 local Workers preview | 200 | `2 + 3 = 5` | None |

Temporarily renaming the generated WASM asset in the preview build made the status assertion fail with HTTP 404.

After the build, run `bun run --cwd apps/web wrangler check startup --outfile .open-next/startup.cpuprofile`. Wrangler 4.177.0 reported a 4,256.01 KiB uncompressed Worker and a 48.4 ms local startup profile window (17.7 ms active). These are below 64 MiB and one second locally. Cloudflare measures startup separately at deployment.

### WEB-01 · Shell and first-load JavaScript

Chromium passed the skip link, keyboard navigation at 375 and 1280 px, and solver checks in both modes. Import `test` from `./fixtures` in each spec. A temporary spec calling `console.error("fixture sentinel")` failed at teardown with that message.

The production shell at `2df8d25` loaded 10 scripts totaling 626,622 bytes on `/`. With Effect, atom-react and vitest pinned to 4.2.2 and the shared runtime added, the same 10 scripts totaled 626,622 bytes (+0). This measures uncompressed JavaScript referenced directly by the HTML. The shell has no runtime consumer yet. Measure again when the first client service imports it.

Run from the repository root after `just verify-wasm` and `bun run --cwd apps/web build` (or the production build in `just verify-e2e`).

```sh
bun -e 'const html = await Bun.file("apps/web/.next/server/app/index.html").text(); const scripts = new Set(Array.from(html.matchAll(/<script[^>]+src="\/_next\/([^"?]+\.js)/g), m => m[1])); console.log(scripts.size, [...scripts].reduce((n, path) => n + Bun.file("apps/web/.next/" + path).size, 0))'
```

## PLAT-02 · Windows overlay and capture

| Graphics mode | OS build | GPU | DX | SDR/HDR | Build | Elevated | DPI | Styles | Frame and marker count | Draw / click / focus / PNG | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Fullscreen | 10.0.26200 | RTX 5070 Ti | DX12 | SDR | debug | No | 1.00 | `0x082801a8` | 3840×2160, 0 marker pixels | Yes / yes / yes / game only | Pass |
| Windowed | 10.0.26200 | RTX 5070 Ti | DX12 | SDR | debug | No | 1.00 | `0x082801a8` | 3842×2192, checked by eye | Yes / yes / yes / game only | Pass |

The owner ran both on 2026-12-26 with commit `70a25b4`. The game offers only these two modes. DX11 and HDR are not tested.

- A click-through HUD stays invisible until `SetLayeredWindowAttributes` sets its opacity.
- In windowed mode the captured frame includes the title bar and a one-pixel border. The windowed run stopped after saving the PNG, because the example compared the frame with `GetWindowRect`. It now uses the DWM frame bounds, which has not been rerun.

## VIS-06 · Windows capture

On 2026-12-27 the owner ran `capture_check` on the Windows PC and reported that everything worked as it should. The printed text, OS build and DX mode of each run were not recorded.

- Eight saved images were reviewed. Sizes, colours and rows are correct at 1920×1080, 1920×1200, 2560×1440 and 2560×1600, and resizing gave a new image at the new size.
- Windowed images include the title bar and a one-pixel border, as in PLAT-02.
- During a switch of screen mode, one image showed the 2560×1440 game in the top left of a black 3840×2160 frame. The window had grown before the game drew at the new size. A reader must not trust the first frame after `Resized`.
- No saved image shows settled fullscreen.

## PLAT-02 · Windows setup

Use the local Windows 10 or 11 desktop. Install Git, Rustup and Visual Studio Build Tools with **Desktop development with C++** and a Windows SDK. Only installation may require administrator approval.

```powershell
winget install -e --id Git.Git
winget install -e --id Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install -e --id Rustlang.Rustup
```

Reopen ordinary PowerShell. Use a checkout containing PLAT-02. The first build can take a while.

```powershell
git clone https://github.com/SanderSpiegelaar/wuwakit.git
cd wuwakit
rustup default stable-x86_64-pc-windows-msvc
cargo build --locked -p wuwakit-desktop --example overlay_check
$dx = 'DX12' # change to DX11 if used by the game
```

1. Turn HDR off. Set the game to windowed and open a menu with a harmless clickable tab well inside the window. Run the first command below.
2. Within eight seconds switch back to the window titled `Wuthering Waves` and hover the tab. When the magenta rectangle appears, click its center once within six seconds. Confirm the tab changes and the game keeps focus. Keep the game foreground until the rectangle disappears. If invisible, wait 25 seconds before switching back.
3. Switch to fullscreen and repeat with the second command. Run the commands separately.

```powershell
.\target\debug\examples\overlay_check.exe windowed $dx
.\target\debug\examples\overlay_check.exe fullscreen $dx
```

Copy each console block from PLAT-02 onward and add whether the marker drew with a transparent surround, the click worked, focus stayed, and the named PNG in `target` shows the game without the HUD. Report any errors. Keep PNGs local unless reviewed for private details. Enter the observations above.

The mode, DX version and SDR setting are operator supplied. The GPU list shows installed adapters. WGC targets only the foreground game window selected after the countdown. A zero count of exact magenta pixels is meaningful only with a visible HUD and a valid game image. Inspect for black frames, color conversion and naturally magenta pixels. If drawing or passthrough fails, check widget compatibility and try the [documented fallback](desktop/scanner.md#overlay) before DESK. If that also fails, stop for the owner's decision.
