# Watch Mode and tuning overlay

[Project guide](../README.md) · PDF pages 2, 3, 7, 8, 11 to 13, and 18 to 20

The player controls the game. `wuwa-vision` reads the selected window locally. `wuwa-desktop` displays accepted results and queues changes. Never inspect game memory, inject code, request elevation, or send mouse or keyboard events. Make the capture behavior visible to the player.

## Capture targets

Evaluate `pinray` as a common interface for SDR. Version 0.2.9 [has no floating-point format](https://docs.rs/pinray/0.2.9/pinray/enum.PixelFormat.html), so Windows HDR needs `windows-capture`. Keep a monotonic timestamp for each frame. Check each backend on actual hardware before claiming support.

| Platform | Proposed backend | Live checks |
| --- | --- | --- |
| Windows 10 and 11 | Windows Graphics Capture (WGC) of the game window. Use `windows-capture` with `Rgba16F` for HDR. DXGI duplication captures a whole display, so it is not the default. | DX11 and DX12, windowed and fullscreen (the game has no borderless mode), SDR and HDR, focus and passthrough |
| Linux and SteamOS | XDG Desktop Portal via `ashpd` and PipeWire via `pipewire-rs` | Permission flow, Wayland and XWayland, compositor support for transparent windows |
| macOS | ScreenCaptureKit | Selected-window capture, permissions, and input passthrough |

On permission loss or an unsupported surface, suspend observations and hide stale advice. The [fixture guide](fixtures.md) covers offline replay.

## Frame processing

The target is under 20 ms per frame for steps 1, 2, 4, and 5 below, on CPU. Report the 95th percentile over the golden fixtures after warm-up and name the CPU. Measure capture and the wait for a stable panel separately. The first version reads English game text only.

1. **Normalize.** Detect SDR, linear scRGB in RGBA16F, or PQ10. Apply the appropriate transfer conversion before tone mapping to SDR RGB8. Compare Reinhard or ACES on CPU SIMD or `wgpu` against paired fixtures.
2. **Locate the screen.** Anchor crops to the right details panel, cost badge, Sonata emblem, stat divider, and lock icon. Use separate anchors for Bag, Upgrade, Tune, and result modals. Target 16:9, 16:10, 21:9, and 32:9. The original fixture list lacks 32:9 examples.
3. **Wait for stability.** Ignore scrolling, fades, flashes, and obstructed values. Two matching panel crops about 100 ms apart are a starting experiment. A capture source may send no new frame while the screen is unchanged, so use a timer as well as frame arrival. Test against the rapid-click clip before choosing a threshold.
4. **Identify icons.** Match DCT perceptual hashes against [patch templates](../backend/game-data.md#scanner-manifest). Map Phantom art to the base Echo ID. Read Sonata and owner badges independently.
5. **Read text.** Use [English PP-OCRv5 mobile FP32](ocr.md) through `ort` on CPU. CoreML misread names, so test any other provider for accuracy first. Preserve decimals and percent signs.
6. **Validate.** Snap a close, unambiguous reading to a legal tier for that stat and patch. Retry an uncertain reading on a later frame. Never turn arbitrary OCR noise into a legal-looking roll.
7. **Commit once.** Send complete, stable observations to [local storage](../backend/sync.md#local-state). A partial scan provides no evidence of deletion. Suppress repeat frames while preserving [distinct copies](../core/account.md#identity-and-updates).

## Recognized screens

`ScreenState` values are `EchoBag`, `EchoUpgrade`, `EchoTune`, `TuneResult`, `ResonatorAttributes`, `ResonatorForte`, `ResonatorChain`, `ResonatorEchoes`, `WeaponInventory`, and `Unknown`. A recognized but obstructed screen commits nothing.

| Screen | Extract or display |
| --- | --- |
| Echo Bag | Echo and Sonata IDs, rarity, cost, level, main stat, visible substats, owner, lock, discard. Only 4-star and 5-star Echoes are read. There are no stills yet to calibrate 2-star and 3-star ribbons, so those are deferred. |
| Upgrade or Tune | Current piece, level, revealed rolls, and [tuning advice](../core/optimizer.md#echo-tuning) after animation settles. These screens show no Sonata, cost, or owner, and Tune hides the level, so the client [adds them from the same session](../core/account.md#identity-and-updates). Without them, show no verdict. The "Upgraded" result counts as an obstructed `EchoUpgrade`. |
| Resonator Attributes, Forte, Resonance Chain | Character, level, ascension, stat summary, skill and node state, sequences. Forte and Chain show no name, so read the highlighted portrait. |
| Resonator Echoes | The selected Echo's details and its slot from 1 to 5, where 1 is the main slot |
| Weapon inventory | Catalog weapon ID from the name and checked against the icon, level, ascension, rank, owner. Rover’s portrait leaves the owner unknown because the panel lacks an element badge. Only 4-star and 5-star weapons are read. We need stills of 1-star, 2-star, and 3-star weapons to calibrate their ribbons and name colors. |
| Other or ambiguous | Return `ScreenState::Unknown` or defer an obstructed observation. Hide the HUD and leave the last valid record intact. |

## Main window

- Choose the capture source, start and stop Watch Mode, and set the Echo cost limit.
- Enter or remove the device token, and show sync status and [rejected changes](../backend/sync.md#diff-payload).
- Answer [unclear matches](../core/account.md#identity-and-updates) and add a second identical copy.
- Remove an Echo or weapon that is no longer in the game.
- Import [Convene history](../backend/sync.md#convene-history).

## Overlay

Depend on `gpui-kit`, which pins and re-exports GPUI. Do not add a second `gpui` dependency. Use it for the main window and a frameless, transparent, always-on-top HUD. Display a compact verdict, best-fit Resonators, chance of improvement, and expected cost only on recognized Echo Bag or tuning screens. For an unclear match, show "Answer the match in wuwakit" and no verdict. Put the HUD in one fixed place beside the details panel, outside the area the scanner reads.

**Design recommendation.** Page 6 suggests optional desktop AI for overlays. Keep the live verdict local so it works offline and never waits on a provider. Reserve AI explanations for an explicit [planner request](../web/planner.md).

The proposed Windows integration uses `raw-window-handle` and the `windows` crate to set `WS_EX_TRANSPARENT`, `WS_EX_LAYERED`, and `WS_EX_NOACTIVATE` on the HUD. GPUI's Windows backend can create windows with `WS_EX_NOREDIRECTIONBITMAP`. It must also call `SetLayeredWindowAttributes`, or the HUD stays invisible. The [Windows check](../checks.md#plat-02--windows-overlay-and-capture) confirmed drawing, focus, click passthrough, and capture on Windows 11 with DX12 and SDR. Validate equivalent behavior independently on other platforms.

Use `tray-icon` and `global-hotkey` for background controls if needed. Hotkeys control wuwakit only. On Linux, `global-hotkey` [supports X11 only](https://docs.rs/global-hotkey/latest/global_hotkey/), so Wayland needs an in-app control. The thread mentions `adabraka-gpui` as a fallback if upstream integration fails. Check widget compatibility before adopting a fork.
