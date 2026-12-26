# Vision & OCR Pipeline (`wuwakit-vision`)

## Core Rules

- **Aspect-ratio independence:** Never hardcode `16:9` pixel coordinates. Anchor every ROI crop dynamically relative to detected UI landmarks (right details panel edge, Echo cost badge, Sonata emblem, divider lines) so `16:9`, `16:10`, `21:9`, and `32:9` scale identically.
- **HDR-to-SDR parity:** Maintain 1:1 perceptual-hash and OCR parity between matched `.exr` (`RGBA16F` scRGB) and `.png` (SDR) fixture pairs in `fixtures/heavy/hdr_exr/`.
- **Legal roll snapping:** Always snap parsed substat decimals strictly to the legal in-game roll table from `scanner-manifest.json`. Reject low-confidence or mid-animation frames instead of persisting corrupted stats.
- **Frame budget:** Keep per-frame inference (tonemap + anchor + perceptual hash + `ort` PP-OCR) under 20 ms on desktop CPUs.

## Visual Verification Loop (Inspect Artifacts Directly)

- Run `just verify-vision` to execute golden PNG/EXR regression tests and emit annotated debug overlays to `target/vision-debug/<case>.png`.
- **Do not guess crop math blind:** When any fixture fails, open and visually inspect `target/vision-debug/<case>.png` (or relevant Watch Mode `.mkv` clip segments) to diagnose anchor drift, cursor occlusion, or digit confusion before adjusting code.
- Never loosen global similarity or confidence thresholds just to pass one fixture—verify negative frames (`fixtures/golden/negative/`) still return `ScreenState::Unknown`.
