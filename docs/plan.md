# Build plan

[Project guide](README.md) · PDF pages 3, 4, 12, 13, 20, and 21

The first release should let a player click an Echo, see tuning advice, and find the same Echo in a browser. That is the end of Phase 3, using the small web app from Phase 2. Page 4 prioritizes that workflow over a manual rotation editor. For implementation, run the two checks below first, then follow the phase order on page 12.

## Before game math

1. Set up the [workspace](architecture.md#workspace-map). The thread suggests `bunx shadcn@latest init -t next --monorepo` for the web base. Check the generated paths against this repository. Add Convex, Better Auth, and the Cargo workspace. Add `fixtures/heavy/` to `.gitignore`.
2. **Browser check.** Export a trivial Rust `add(a, b)` through `wuwa-wasm`. Load it in the [worker](web/dashboard.md#solver-worker) under Next.js with Turbopack. Confirm that calling it with 2 and 3 returns 5 in development and a production build.
3. **Windows check.** Capture one real game frame while a transparent, always-on-top GPUI window is visible. Verify that clicks reach the game and focus stays there. Check the captured frame for overlay artifacts. Use the [desktop guide](desktop/scanner.md#overlay) if the window intercepts input.

Record the OS, graphics mode, build mode, and observed result for each applicable check in `docs/checks.md`. A successful cross-compile cannot demonstrate click-through behavior.

## Implementation order

The [tickets](tickets/README.md) split these phases into work items. Phase 3 checks team search and reimport natively and through `wuwa-wasm`, because their web views ship in Phase 4. The week ranges are Gemini's estimates. Use the exit checks to decide when to proceed.

| Phase | Deliverables in dependency order | Exit check |
| --- | --- | --- |
| 1 · Weeks 1 to 3 | [WOS and generated types](core/account.md), [patch data, ingestion route, and game-data bundle](backend/game-data.md), [damage fixture](desktop/fixtures.md#14-damage-values), [formulas, single-character search, tuning](core/optimizer.md), `wuwa-wasm` bindings for them | Augusta, Mortefi, and Verina give matching native and WASM results. Its calculated hits match the [recorded damage](core/optimizer.md#combat-math). A bad patch leaves the last usable data intact. |
| 2 · Weeks 4 to 6 | [Fixture items 1 to 11, recorded and labeled](desktop/fixtures.md), [scanner manifest with the icon-hash tool](backend/game-data.md#scanner-manifest), [Watch Mode and OCR](desktop/scanner.md), [main window](desktop/scanner.md#main-window), small web app with sign-in, [Devices page](web/dashboard.md#views-and-behavior), and read-only Echo list, [Convene, SQLite, device pairing and sync](backend/sync.md) | Replay a scan offline. Pair and revoke a device. Reconnect and retry the same batch. The browser subscription sees each item once. |
| 3 · Weeks 7 to 8 | [Live HUD](desktop/scanner.md#overlay), kits and scenarios for a second team the owner names, fixture items 12 and 13 with their aspect ratios and HDR, [multi-team search and farming](core/optimizer.md), [JSON converters](core/account.md#interchange) | Tuning advice waits for a stable frame. Two simultaneous squads never share a physical item. Export and reimport a known build. |
| 4 · Weeks 9 to 11 | [Dashboard and Abby cards](web/dashboard.md), [guide, cycle, and banner ingestion](backend/game-data.md), [planner](web/planner.md) | From one card, without the desktop app, get an endgame explanation for that build, with actions that need more data disabled. Exercise all four actions with a mock provider. Verify the dashboard still works without a key. |

## Development split

- **macOS** is the primary workstation. Develop the Rust core, worker, dashboard, Convex functions, ingestion, and OCR here. Replay [Windows fixtures](desktop/fixtures.md) locally.
- **Windows** needs Git, the MSVC Rust toolchain for `x86_64-pc-windows-msvc`, and Visual Studio Build Tools with **Desktop development with C++** and the Windows SDK. The thread suggests `winget install Rustlang.Rustup` for rustup.
- Use native Windows for live DX11 and DX12 capture, HDR surfaces, the overlay, and game log discovery. Remote editing and builds are optional. Launch the GUI in the player's interactive desktop session. WSL and a remote shell alone do not prove this behavior.
- Start Windows and Linux capture work first. Follow with macOS ScreenCaptureKit. Test each live backend separately from recorded frame replay.

Run CI builds on Windows, macOS, and Linux early. Local checks are the `verify-*` recipes in the root `justfile`. The Windows package ships in Phase 3. Linux and macOS packages follow in Phase 4, after live tests.

## Windows package and publisher (PLAT-07)

**Recommend a per-user Inno Setup EXE and Azure Artifact Signing Basic (Public Trust)** if eligible. Inno handles upgrades and removal while letting us include the DLLs the app needs. Azure has the lowest recurring cost here and supports GitHub identity federation. **Pending owner decision** on publisher type, country and spend. No purchase or Windows acceptance test yet. Sources checked December 27, 2026. Prices in USD before tax.

### What the player installs

Keep programs under `%LOCALAPPDATA%\Programs\WuWaKit`, separate from `%LOCALAPPDATA%\wuwakit\state.db`. Use only current-user shortcuts and registry entries. Reject any build that requests elevation, including for prerequisites.

| Format | Install, upgrade and removal |
| --- | --- |
| **Inno Setup** | Set [`PrivilegesRequired=lowest`](https://jrsoftware.org/ishelp/topic_setup_privilegesrequired.htm) and `DefaultDirName={localappdata}\Programs\WuWaKit`. Run Setup again with the same [AppId](https://jrsoftware.org/ishelp/topic_setup_appid.htm) and a higher version. Remove through Installed apps. [Inno requests a license purchase for commercial use](https://jrsoftware.org/isinfo.php). |
| cargo-dist MSI | [Default WiX output](https://github.com/axodotdev/cargo-dist/blob/main/book/src/installers/msi.md) targets Program Files and only includes binaries. Set `allow-dirty = ["msi"]` and maintain `wix/main.wxs` with per-user scope, limited privileges, [ALLUSERS unset](https://learn.microsoft.com/en-us/windows/win32/msi/allusers), LocalAppDataFolder and explicit DLLs. Preserve UpgradeCode for major upgrades. Run the newer MSI, remove through Installed apps. More template maintenance. |
| ZIP | Extract all files into a versioned subfolder and launch the signed EXE. Extract the next version alongside it, switch shortcuts and remove the old program folder manually. No registered uninstall or publisher signature on the archive. |

### Signing decision

| Publisher | Route and identity check | Budget and wait |
| --- | --- | --- |
| Individual in US or Canada | [Azure Public Trust](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart). Individual billing account, legal name and address matching government ID. The player sees the person's name. | [Basic](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-change-sku) $9.99/month ($119.88/year), 5,000 signatures/month then $0.005 each. Allow 1–20 business days for validation, longer if more documents are needed. |
| Organization in US, Canada, EU, UK, Australia, New Zealand, Japan, South Korea, Singapore, Switzerland, Norway or Israel | Same [Azure route](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart). Verify legal registration, address, representative and company-domain email. The player sees the legal entity. | Same Basic price and validation window. |
| Other locations or failed Azure eligibility | SSL.com [IV for a person](https://www.ssl.com/products/software-integrity/code-signing/iv/) with government ID or [OV for an organization](https://www.ssl.com/products/software-integrity/code-signing/ov/) with business registration and callback. Confirm [country eligibility](https://www.ssl.com/country-codes/) before ordering. Cuba, Iran and North Korea are excluded. If neither provider accepts the publisher, hold public release. | Either certificate costs $129 for one year plus [eSigner tier 1](https://www.ssl.com/guide/esigner-pricing/) at $20/month for 20 signatures after 30 free days ($349 for the certificate and 11 paid months), or $180 per 240 annual signatures. Allow 3–5 days after complete submission and callback. IV issuance can take minutes **after** identity verification. |

For PLAT-10, sign and timestamp the app before packaging, then the installer. [Azure's GitHub Action](https://github.com/Azure/artifact-signing-action) supports OIDC with a federated identity scoped to the signing profile. [SSL.com's action](https://github.com/SSLcom/esigner-codesign) needs protected username, password, credential ID and TOTP secret. Neither workflow was run.

**First download.** [Microsoft's SmartScreen guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) says a new signed build can still show “Windows protected your PC” as an unrecognized app. More info shows the verified publisher. Expect this for Azure Public Trust, IV, OV and EV. EV no longer bypasses the warning. Reputation takes downloads and time, with no guaranteed threshold. Unsigned or self-signed builds lack a trusted publisher. SmartScreen and an administrator prompt are separate checks.

### Files verified on macOS

- Rust 1.100.1, `cargo xwin build --offline --locked --target x86_64-pc-windows-msvc -p wuwakit-desktop --bin wuwakit-desktop` succeeded (dev profile, debug info off). LLVM's `llvm-readobj --coff-imports` found **DirectML.dll** and **MSVCP140.dll, MSVCP140_1.dll, VCRUNTIME140.dll, VCRUNTIME140_1.dll**. The [vision crate](../crates/wuwa-vision/Cargo.toml) uses ort defaults. ONNX Runtime links statically here, with no onnxruntime.dll import. Copy the actual DirectML file beside the EXE, resolving the build symlink. Recheck release imports and ship the licensed [app-local x64 VC++ runtime](https://learn.microsoft.com/en-us/cpp/windows/redistributing-visual-cpp-files) with updates, avoiding a machine-wide install.
- Include LICENSE and the PLAT-11 notices. [Desktop startup](../crates/wuwa-desktop/src/main.rs) registers GPUI Kit's embedded icons and uses system fonts. No loose fonts or UI icons. Embed the Windows app icon at release. [Patch data](../crates/wuwa-desktop/src/patch_data/mod.rs) fetches the bundle and scanner manifest. The OCR loader downloads and verifies `ocr.onnx` on demand. Only tests call it today, so startup alone does not populate the model cache.
- `unzip -t` passed for a local unsigned inspection ZIP with the EXE, DirectML and LICENSE. It lacks the VC++ redistributables and is unsuitable for distribution. No WiX or Inno compiler installed here. Neither installer was built.

### Owner check on Windows 10 and 11 — untested for all three formats

1. Use a fresh standard account per format and two signed versions A and B. Download through a browser. Run `Get-AuthenticodeSignature .\Setup.exe | Format-List Status,SignerCertificate` in PowerShell, substituting the MSI or extracted EXE as applicable. Require Valid and the expected publisher. Record SmartScreen text and publisher if shown. Stop on any elevation prompt.
2. Install A as above. Repeat the signature check on the installed EXE. Launch, check icons and text, pair a test account and scan an Echo. Once OCR is wired in, start Watch Mode online, restart offline and replay the same frame. Check recognition without another download.
3. Close the app, install B as above and confirm the new version, saved Echo and pairing. Close and uninstall B (for ZIP remove only the extracted program folders and shortcuts). Confirm programs and shortcuts are gone and state.db remains. Reinstall B and confirm the Echo and pairing survive without reauthorization.
