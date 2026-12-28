# Platform tickets

Scope: the workspace, CI, the two feasibility checks, one end-to-end check per phase exit, packaging, deployment, the GPL source offer, and releases. Guides: [build plan](../plan.md) and [architecture](../architecture.md). Phase 0 means [before game math](../plan.md#before-game-math).

| ID | Title | Phase | Size | Needs |
| --- | --- | --- | --- | --- |
| PLAT-01 | Land the workspace scaffold | 0 | S | none |
| PLAT-02 | Build and run the Windows overlay and capture check | 0 | L | PLAT-01 |
| PLAT-03 | Prove the WASM worker in development and production | 0 | M | PLAT-01 |
| PLAT-04 | Run CI on Linux, Windows, and macOS | 0 | M | PLAT-01, PLAT-03 |
| PLAT-05 | Check the Phase 1 exit | 1 | M | PLAT-04, CORE-08, DATA-13, SOLV-06, SOLV-14 |
| PLAT-06 | Run the vision suite in CI | 2 | S | PLAT-04, VIS-08 |
| PLAT-07 | Research: choose the Windows package and signing route | 2 | S | PLAT-02, VIS-05 |
| PLAT-08 | Check the Phase 2 exit | 2 | M | PLAT-05, VIS-15, DESK-16, WEB-04 |
| PLAT-09 | Deploy Convex and the web app to a protected production | 3 | L | PLAT-04, DATA-13, BACK-09, WEB-03, WEB-04 |
| PLAT-10 | Package and sign the Windows app | 3 | L | PLAT-07, PLAT-09, DESK-18 |
| PLAT-11 | Offer the source and ship licence notices | 3 | M | PLAT-09, PLAT-10 |
| PLAT-12 | Release from one tag and rehearse rollback | 3 | M | PLAT-09, PLAT-10, PLAT-11 |
| PLAT-13 | Check the Phase 3 exit | 3 | M | PLAT-08, PLAT-10, SOLV-16, SOLV-24 |
| PLAT-14 | Publish the first release | 3 | S | PLAT-11, PLAT-12, PLAT-13, DATA-01, DATA-16, VIS-24, VIS-25, WEB-30 |
| PLAT-15 | Check the Phase 4 exit | 4 | M | PLAT-05, WEB-24, WEB-29 |
| PLAT-16 | Package the Linux app | 4 | M | PLAT-12, DESK-21 |
| PLAT-17 | Package and notarize the macOS app | 4 | L | PLAT-12, DESK-20 |

## PLAT-01 · Land the workspace scaffold

**Phase** 0 · **Size** S · **Needs** none

**Goal.** A fresh clone installs, builds, and passes `just verify-ci`. The scaffold is on `main` since December 26, 2026. What remains is the check below.

**Do.**
- Compare the paths with the [workspace map](../architecture.md#workspace-map). Add `.gitattributes` with `* text=auto eol=lf`, so golden JSON and hashes match on Windows.
- Better Auth and the Convex schema come from BACK. Do not add them here.

**Done when.**
- In a fresh clone, `bun install --frozen-lockfile` and `just verify-ci` pass.
- `cargo run -p wuwakit-desktop` opens the window on macOS.
- `git ls-files` lists no `.env` file, build output, or video.

## PLAT-02 · Build and run the Windows overlay and capture check

**Phase** 0 · **Size** L · **Needs** PLAT-01

**Goal.** We know whether a GPUI HUD can sit over the real game, pass clicks through, and stay out of the captured frame. This is the largest unknown in the project, so start it first.

**Do.**
- Add `crates/wuwa-desktop/examples/overlay_check.rs`, for Windows only. It opens a transparent HUD, captures one frame of a chosen window with Windows Graphics Capture, and saves a PNG.
- GPUI 0.3.0 already gives `WindowKind::PopUp` the styles `WS_EX_TOOLWINDOW` and `WS_EX_TOPMOST`. It adds `WS_EX_NOREDIRECTIONBITMAP` when it uses DirectComposition. Add the three [overlay styles](../desktop/scanner.md#overlay) through the window handle that `gpui::Window` exposes, and check that the HUD still draws.
- Put the style code in `src/overlay/windows.rs`, so DESK can keep it. The capture code is throwaway. VIS writes the real backend.
- Use `windows-capture` (2.0.1 is current). Windows HDR [needs it anyway](../desktop/scanner.md#capture-targets).
- Add `--all-targets` to `verify-win-compile`. Without it, the recipe skips examples.
- Create `docs/checks.md` and record OS build, GPU, graphics mode, DX11 or DX12, SDR or HDR, build mode, and result.
- If the window blocks input or stops drawing, try the documented `adabraka-gpui` fallback. If that fails too, stop and ask the owner before DESK starts the HUD.

**Done when.**
- `just verify-win-compile` passes on macOS.
- On Windows with the game running, a click on the HUD area reaches the game and the game keeps focus.
- The saved frame shows the game without HUD pixels.
- The app ran without administrator rights. `docs/checks.md` holds the result for windowed and for fullscreen.

**Owner action.** A Windows 10 or 11 PC with the game, the [MSVC tools](../plan.md#development-split), and about 30 minutes in the game.

**Not included.** HDR frames, tray, hotkeys, and HUD content.

## PLAT-03 · Prove the WASM worker in development and production

**Phase** 0 · **Size** M · **Needs** PLAT-01

**Goal.** An automated browser test shows that the worker loads Rust under Turbopack in both modes.

**Do.**
- Run `solver.worker.ts` first and fix what fails. If the bundler cannot resolve the `.wasm` file, use the [`public/wasm/` route](../web/dashboard.md#solver-worker).
- Add Playwright with `apps/web/e2e/solver.spec.ts`. The `.spec.ts` name keeps it out of the Vitest projects, which match `*.test.ts`.
- Add `@opennextjs/cloudflare` 1.21.2 or newer with `wrangler`, an `open-next.config.ts`, and a `wrangler.jsonc` with `nodejs_compat`. The [adapter](https://opennext.js.org/cloudflare) supports Next.js 16 and Turbopack. Add no cache bindings until a page uses `"use cache"`.
- Add a `verify-e2e` recipe that builds the WASM package, then runs the test against `next dev` and against `opennextjs-cloudflare preview`, which runs the production build in the Workers runtime.
- Record the uncompressed Worker size. The [limit](https://developers.cloudflare.com/workers/platform/limits/) is 64 MiB, and startup must stay under one second.
- Record browser, build mode, and result in `docs/checks.md`.

**Done when.**
- `just verify-e2e` passes. `apps/web/e2e/solver.spec.ts` checks solver parity and interactivity in both modes and fails on any console error.
- The run in the Workers runtime requests the `.wasm` file with status 200.

## PLAT-04 · Run CI on Linux, Windows, and macOS

**Phase** 0 · **Size** M · **Needs** PLAT-01, PLAT-03

**Goal.** Every pull request proves that the workspace builds outside the author's machine.

**Do.** Add `.github/workflows/ci.yml` that calls the `just` recipes and repeats none of their commands.

| Job | Runner | Runs | When |
| --- | --- | --- | --- |
| Rust | Linux, Windows | `just verify-rust` | Pull requests that touch Rust, and `main` |
| Rust | macOS | `just verify-rust` | Manual runs |
| Web | Linux | `just verify-schema`, `just verify-web`, `just verify-e2e` | Every pull request, and `main` |

- macOS minutes count [ten times](https://docs.github.com/en/billing/reference/actions-runner-pricing) on a private repository, and macOS is the main workstation. That is why the owner chose on 2026-12-26 to run it only by hand.
- GPUI builds with X11 and Wayland on Linux. Find the needed `apt` packages by building, and list them in the workflow.
- Pin tool versions to the ones in use: Rust from `rust-toolchain.toml`, Bun from `package.json`, `wasm-pack` 0.15.2. Pin actions to commit SHAs. Give the workflow `contents: read` and no secrets.
- Cache Cargo and Bun. Cancel older runs of the same pull request.
- Skip `verify-win-compile` in CI. The Windows job compiles that code natively.

**Done when.**
- A pull request with a Clippy warning, a stale generated type, a lint error, or a failing test is red. Try each once.
- One manual run on `main` is green on all three systems.

## PLAT-05 · Check the Phase 1 exit

**Phase** 1 · **Size** M · **Needs** PLAT-04, CORE-08, DATA-13, SOLV-06, SOLV-14

**Goal.** The [Phase 1 exit check](../plan.md#implementation-order) passes on real parts wired together, not on each area's own test data.

**Do.**
- Add `just verify-phase1`. It starts a [local Convex deployment](https://docs.convex.dev/cli/local-deployments), publishes the real bundle through `/api/ingest/batch` and `/api/ingest/activate`, and serves the file over local HTTP in place of R2.
- Load the bundle by the URL and hash from `GET /api/manifest/latest`. Run Augusta, Mortefi, and Verina in the browser worker and natively.
- Then send a bad patch in three ways: an invalid row, a bundle with a wrong hash, and a run that stops before activation.
- Run it in CI on `main`.

**Done when.**
- Native and browser results agree within `1e-4` relative error for all three Resonators.
- Each recorded hit is within 1 point of the [displayed number](../core/optimizer.md#combat-math).
- After each bad patch, the manifest endpoint still returns the previous version and the clients still calculate.
- `docs/checks.md` names the patch, the bundle hash, and the commit.

**Owner action.** The [damage recordings](../desktop/fixtures.md#14-damage-values) must exist. SOLV and DATA need them earlier.

## PLAT-06 · Run the vision suite in CI

**Phase** 2 · **Size** S · **Needs** PLAT-04, VIS-08

**Goal.** A recognition regression turns a pull request red.

**Do.**
- Add `just verify-vision` to `verify-ci` and to CI on Linux and Windows. Cache the OCR models by their SHA-256.
- Upload `target/vision-debug/` when the job fails.
- `fixtures/heavy/` is not in Git. Show its cases as [missing, not passed](../desktop/fixtures.md#label-and-replay).
- Do not gate on the 20 ms target. CI hardware varies. VIS measures it on a named CPU.

**Done when.**
- A deliberately wrong label fails the job, and the annotated image can be downloaded.
- The job summary lists the skipped heavy cases.

## PLAT-07 · Research: choose the Windows package and signing route

**Phase** 2 · **Size** S · **Needs** PLAT-02, VIS-05

**Question.** Which package format and certificate let a player install the app without administrator rights and with a signed publisher?

**Known on December 26, 2026.**
- [cargo-dist 0.34.0](https://github.com/axodotdev/cargo-dist/releases) builds an MSI that installs to `%ProgramFiles%` by default and [contains only the app's binaries](https://github.com/axodotdev/cargo-dist/blob/main/book/src/installers/msi.md). That location normally needs elevation, and the project has [no administrator requirement](../README.md#rules-for-every-task).
- It [signs x86_64 EXE and MSI files](https://axodotdev.github.io/cargo-dist/book/supplychain-security/signing/windows.html) through SSL.com eSigner or Azure Artifact Signing.
- Azure accepts organizations in the EU and several other countries, but [individuals only in the United States and Canada](https://learn.microsoft.com/azure/artifact-signing/quickstart).

**Method.**
- Build the current app three ways: cargo-dist with a hand-edited per-user MSI, a per-user native installer such as Inno Setup, and a plain ZIP.
- Install each on a standard Windows account. Include ONNX Runtime files if they are separate. Try upgrade and uninstall.
- Compare certificate price, waiting time, and whether signing works from GitHub Actions.

**Done when.** `docs/plan.md` names one format and one signing route with the reason, and the owner has approved the cost.

**Unblocks.** PLAT-10. Do it in Phase 2, because identity checks for a certificate take time.

**Owner action.** Say whether the publisher is a person or an organization and in which country. Then buy the certificate or open the signing account.

## PLAT-08 · Check the Phase 2 exit

**Phase** 2 · **Size** M · **Needs** PLAT-05, VIS-15, DESK-16, WEB-04

**Goal.** A recorded scan travels from frames to SQLite to Convex to an open browser, once per item.

**Do.**
- Add `just verify-phase2` for the parts that need no sign-in: replay `clip_bag_steady_20s.mkv` into an empty database, sync to a local Convex deployment with a seeded test token, and drop one response so the batch is retried.
- Write the signed-in steps in `docs/checks.md` and run them once on the development deployment. Production sign-in is OAuth only. The test session from BACK-02 exists only on local deployments.

**Done when.**
- Replay works with the network off, and the item count equals `unique_count` in the clip's label.
- After the lost response, a newer local edit, and the retry, Convex holds each item once with the [newer edit](../backend/sync.md#diff-payload).
- With the Echo list open, new items appear without a reload and no item appears twice.
- After the device is revoked, the next sync gets a 401, the desktop pauses, and local data still opens.

**Owner action.** Sign in with a real OAuth account on the development deployment.

## PLAT-09 · Deploy Convex and the web app to a protected production

**Phase** 3 · **Size** L · **Needs** PLAT-04, DATA-13, BACK-09, WEB-03, WEB-04

**Goal.** `wuwakit.com` runs on production services, and only the owner can open it until PLAT-14.

**Do.**
- Deploy with `opennextjs-cloudflare build` and `opennextjs-cloudflare deploy` from GitHub Actions, where Rust and `wasm-pack` are already set up. Turn off Cloudflare's own Git builds.
- Build the released WASM package without the `parity` feature. `just verify-wasm` turns it on, because the parity test needs its exports.
- Run the web build inside `convex deploy --cmd`. It builds first and pushes functions after, so a failed web build changes nothing. Upload the web app last.
- Put [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) in front of `wuwakit.com` and allow only the owner. Turn off the `workers.dev` address and preview URLs, because Access on the domain does not cover them. Opening the site to others is distribution of the WASM, which needs the [source offer](../backend/game-data.md#reusing-gpl-code) first.
- Keep `cdn.wuwakit.com` outside Access, because the desktop app downloads from it. Upload only data from sources that [DATA-01](data.md) lists.
- Measure CPU time per request. The free plan stops at [10 ms](https://developers.cloudflare.com/workers/platform/limits/), which server rendering can exceed. If it does, ask the owner to approve Workers Paid.
- Put secrets in a GitHub `production` environment that needs the owner's approval. Convex server secrets go into the Convex deployment. No LLM key belongs in either place.
- Set production `SITE_URL`, the OAuth callbacks, and the public variables from `apps/web/.env.example`. Allow the web origin in the R2 CORS rule.
- Load the active game data with DATA's `--prod` run.

**Done when.**
- A deployment from CI succeeds, and signing in works with each provider on `https://wuwakit.com`.
- The worker returns a result there, using the bundle from `cdn.wuwakit.com`.
- A signed-out visitor from outside gets the Cloudflare Access login page, and the `workers.dev` address does not answer.
- The deployed JavaScript names the production Convex URL and no development URL.

**Owner action.** Cloudflare and Convex production accounts, a Cloudflare API token limited to this Worker, `wuwakit.com` as a Cloudflare zone, DNS for `wuwakit.com` and `cdn.wuwakit.com`, Discord and Google production OAuth apps, and entry of all secrets.

## PLAT-10 · Package and sign the Windows app

**Phase** 3 · **Size** L · **Needs** PLAT-07, PLAT-09, DESK-18

**Goal.** A player installs, starts, upgrades, and removes the app on Windows without administrator rights.

**Do.**
- Build with the format from PLAT-07 on a Windows runner. Sign the EXE and the installer.
- Include `LICENSE`, and ONNX Runtime files if needed. PLAT-11 adds the notices file. OCR models are [downloaded on first use](../backend/game-data.md#scanner-manifest).
- Set the production sync and CDN addresses at build time. Release builds must not read `.env` or `WUWAKIT_DEV_SYNC_TOKEN`.
- Hide the console window in release builds, and set the icon and version.
- Without a console, a second instance exits silently, because DESK-02 prints "already running" to the terminal. Show that message, and any other startup error, in a native dialog.
- An upgrade or uninstall keeps the SQLite database and the stored token. Say so in the uninstaller or the release notes.

**Done when.**
- On a clean Windows 10 or 11 machine with a standard account, the app installs without an elevation prompt and shows the publisher name.
- First start downloads the models. A second start with the network off still recognizes a replayed frame.
- An upgrade over an older version keeps the scanned Echoes and the pairing.
- `Get-AuthenticodeSignature` reports `Valid` for the EXE and the installer.

**Owner action.** The signing account from PLAT-07, with its secrets entered in GitHub.

**Not included.** Automatic updates. The guides do not ask for them.

## PLAT-11 · Offer the source and ship licence notices

**Phase** 3 · **Size** M · **Needs** PLAT-09, PLAT-10

**Goal.** Everyone who gets the desktop app or loads the web app can get the matching source, as [game data](../backend/game-data.md#reusing-gpl-code) requires before the first public release.

**Do.**
- Put the commit into both builds. Show a "Source code (GPL-3.0)" link to that exact commit in the web footer on every page and in the desktop main window. Add the licence text and the no-warranty notice.
- Attach a source archive of the tag to each release. It must include the lockfiles and build recipes.
- Check the licences of every shipped Rust crate, npm package, font, and OCR model for GPL-3.0 compatibility. Generate one notices file for the desktop package and one for the web app, and add them to both builds. `cargo-about` covers the Rust part.
- Search for ported Wuthering Tools files. Each needs its source file, commit, and change note at the top.
- Prepare the repository for publication: scan the whole Git history for secrets and private recordings. The 31 screenshots committed on December 26, 2026 show the owner's player ID. That is fine while the repository is private, so ask the owner again here. Report findings to the owner and do not rewrite history without approval.

**Done when.**
- From an installed app and from the site, the link opens the commit that built it.
- A build from the source archive, following the README, passes `just verify-ci` on a clean machine.
- CI fails when a new Rust dependency has a licence outside the allowed list.
- The history scan result is in the pull request.

**Not included.** Credits for game data and artwork, which DATA-01 records.

## PLAT-12 · Release from one tag and rehearse rollback

**Phase** 3 · **Size** M · **Needs** PLAT-09, PLAT-10, PLAT-11

**Goal.** One tag produces a matching backend, web app, and desktop package, and each can be taken back.

**Do.**
- Add `.github/workflows/release.yml` for `v*` tags. Check that the tag equals the Cargo workspace version, run all checks, build and sign, then deploy after the owner's approval. End with a **draft** GitHub Release that has the installer, checksums, and source archive.
- Take a Convex backup before the deployment.
- Write `docs/release.md` with the steps and this rollback table.

| Part | Roll back by | Limit |
| --- | --- | --- |
| Web | [`wrangler rollback`](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/) | Reaches the last 100 versions. Open pages may ask for files that the older version lacks. |
| Convex | Deploy the previous tag | The old schema must [accept the stored data](https://docs.convex.dev/production/overview), so add fields as optional and remove them one release later |
| Desktop | Mark the older release as latest | Installed copies stay. The backend must keep accepting the previous release's `schemaVersion`. |
| Game data | `POST /api/ingest/activate` with the earlier version | Needs the earlier bundle and manifest to stay in R2 |

**Done when.**
- A test tag creates a draft release with all files and publishes nothing.
- A rollback of each part has been rehearsed on the protected production, with its duration in `docs/release.md`.
- The previous desktop build still syncs after the new backend is deployed.

## PLAT-13 · Check the Phase 3 exit

**Phase** 3 · **Size** M · **Needs** PLAT-08, PLAT-10, SOLV-16, SOLV-24

**Goal.** The [first-release workflow](../plan.md#build-plan) works in the real game: click an Echo, see tuning advice, and find the same Echo in the browser.

**Do.**
- Use the packaged Windows app from PLAT-10 and the production services from PLAT-09.
- Add `just verify-phase3` for the parts that need no game. The team and import views ship in Phase 4, so call the search and the converters through `wuwa-wasm` and natively.
- Record the live steps in `docs/checks.md`.

**Done when.**
- During a real tuning animation, the HUD shows no verdict until the panel is stable, then one verdict. Replaying `clip_tuning_0_to_25.mkv` gives the same order.
- The HUD hides on other screens. Clicks and focus still go to the game in windowed and fullscreen mode, as in PLAT-02.
- The clicked Echo appears in the browser with the same level and substats.
- Two squads that both want the same Echo and weapon get an assignment that uses each item once.
- A known build exported to each format and imported again keeps its stats, owners, and duplicate copies.

**Owner action.** Play on the Windows PC for the live steps, and name the second team before SOLV and DATA start on it.

## PLAT-14 · Publish the first release

**Phase** 3 · **Size** S · **Needs** PLAT-11, PLAT-12, PLAT-13, DATA-01, DATA-16, VIS-24, VIS-25, WEB-30

**Goal.** Players can download the app and open the site.

**Do.**
- Check that every published asset and data source has a row and a credit line in `docs/data-sources.md`.
- Write the README and release notes: what the app reads, that it makes no promise about anti-cheat enforcement, English game text only, and only the platforms and modes that were tested.
- In this order, each step after the owner confirms it: make the repository public, publish the draft release, and remove the protection from the production site.

**Done when.**
- From a signed-out browser, the site loads, the source link opens, and the installer downloads and verifies.
- One new player account completes sign-in, pairing, and a first sync.

**Owner action.** Every step in this ticket is public. The owner gives the final go.

## PLAT-15 · Check the Phase 4 exit

**Phase** 4 · **Size** M · **Needs** PLAT-05, WEB-24, WEB-29

**Goal.** A player with one card and no desktop app gets an endgame explanation, and the dashboard works without AI.

**Do.**
- Run the specs from WEB-28 and WEB-29 in `verify-e2e`. Do not write a second planner spec. Use a local Convex deployment seeded through the ingestion route, a permitted Abby card, a synthetic key, and a mock provider at the network boundary.
- Record every outgoing request during the run.

**Done when.**
- Signed out, with one imported card, the endgame action explains that build. Actions that lack inputs are disabled and [say which](../web/planner.md#guided-actions).
- All four actions complete with a full diagnostic. A response with an invented percentage shows the notice instead.
- The synthetic key appears only in requests to the mock provider, never in a request to Convex or Next.js.
- With no key stored, the bag, build, team, and farming views work.
- One run with a real provider is recorded in `docs/checks.md`.

**Owner action.** One Abby card that may be stored as a fixture, and a provider key the owner enters for the real run.

## PLAT-16 · Package the Linux app

**Phase** 4 · **Size** M · **Needs** PLAT-12, DESK-21

**Goal.** A Linux or SteamOS player can install the same release.

**Do.**
- Compare an AppImage with a cargo-dist archive on one desktop distribution and on SteamOS. Pick the one that runs on both.
- Check that the portal permission prompt, the Secret Service, and the tray work from the package.
- Add the build to `release.yml`, with the source link and notices.

**Done when.** On both systems the package starts without root rights, captures the game after the portal prompt, and stores the token. Untested compositors are listed as untested.

**Owner action.** A Linux or SteamOS device with the game.

## PLAT-17 · Package and notarize the macOS app

**Phase** 4 · **Size** L · **Needs** PLAT-12, DESK-20

**Goal.** A macOS player can open the downloaded app without a security workaround.

**Do.**
- Build an `.app` with a fixed bundle ID, signed with a Developer ID certificate and notarized. The cargo-dist guide lists no `.app` or DMG output, so expect a separate bundling step.
- Keep the bundle ID and signing identity stable. Check that the screen recording permission survives an upgrade.
- Add the build to `release.yml`, with the source link and notices.

**Done when.** On a Mac that never ran the app, the download opens without a Gatekeeper warning beyond the normal first-open question, capture works after the permission prompt, and `spctl --assess` accepts the app.

**Owner action.** An Apple Developer Program membership and its certificate.
