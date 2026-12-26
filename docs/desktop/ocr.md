# English scanner OCR

Use **PaddlePaddle English PP-OCRv5 mobile FP32** for [Watch Mode](scanner.md). It read every sampled row, including the hyphen and digits in `Mirabelle MBD-01: Fractured`. Use recognition alone for anchored lines. Split wrapped labels into separate lines. These crops do not test automatic localization.

## Golden rows on Apple M5 Pro

Exact matches include case, whitespace and punctuation. Times are milliseconds per row on one CPU thread.

| Mobile recognizer | Names /18 | Labels /15 | Values /74 | Median (range of medians) | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| English v5 FP32 | 18 | 15 | 74 | 3.88 (3.86–3.95) | 11.88 |
| Multilingual v5 FP32 | 13 | 15 | 74 | 4.50 (4.49–4.54) | 13.72 |
| English v4 FP32 | 11 | 12 | 74 | 3.88 (3.86–3.93) | 11.88 |
| English v5 dynamic UINT8 | 10 | 3 | 72 | 5.93 (5.91–6.00) | 14.93 |

Of 48 decimal points, 48 percent signs, 21 sixes, 19 eights, 14 nines, 39 zeros and 24 ones in values, the only errors were two missing percent signs (`6.3%` and `8.6%`) with UINT8. It also read `MirabetleMBD-01: Fractured`. Four multilingual name errors were leading spaces. The fifth added a comma to `Kernel Puppet: Worry`.

The [107 hand-cut rows](ocr-rows.csv) come from 3840×2160 SDR Echo Bag and weapon stills in `fixtures/golden`. Each distinct name appears once. Names have one each of J, K, W, Z, hyphen, 0, 1, 2 and 4, five colons, no Q or X in either case, no apostrophes and no accented letters. Other resolutions, HDR and unseen names need separate checks.

## VIS-08 reproduction

Use the CSV pixel bounds with exclusive right and bottom edges. Resize RGB with bilinear filtering (Pillow 13), height 48, width rounded up proportionally, no padding. Feed planar BGR float32 `[1,3,48,width]`, each byte divided by 127.5 minus 1. Greedy CTC takes the highest score per step, collapses consecutive repeats, then removes blank 0. Classes 1–436 follow the [English dictionary](https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx/blob/3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b/inference.yml) in order, 437 is space.

Use `ort = "=2.0.0-rc.15"` (ONNX Runtime 1.31) with `AutoDevicePolicy::PreferCPU`. The default selected CoreML on this Mac and missed all 18 English v5 names. Reuse a local session. The release probe timed inference through decoding on prepared tensors, one warm-up pass then five passes alternating models. The table gives medians across passes. All outputs were stable.

Start with four intra-op threads for VIS-08. A separate five-pass English v5 run kept all 107 matches and gave 2.59 ms median (2.50–3.01), 6.29 ms p95. Summing Ironhoof and its first five values took 15.8 ms median versus 24.8 ms on one thread. The full 20 ms frame target remains unverified. Reuse unchanged rows and measure full panels before shipping.

## Files and distribution

All sources below carry Apache-2.0. Hashes identify the tested ONNX bytes. Only the two FP32 v5 files are upstream exports.

| Source | Bytes | SHA-256 |
| --- | ---: | --- |
| [English v5](https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx/resolve/3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b/inference.onnx) | 7,848,423 | `b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f` |
| [Multilingual v5](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/ed152b8b495f84de93cda5709d768548a9127622/inference.onnx) | 16,534,782 | `da72dc72ca4dc220df0dfde68c1dedc31c58d3e76a25871122e5056227d50092` |
| [English v4](https://huggingface.co/PaddlePaddle/en_PP-OCRv4_mobile_rec/tree/f97b62fdc0eb71c689393a19a4b21baa1795c9ab), Paddle2ONNX 2.1.0 | 7,683,280 | `f2a448437463039cb27aa55e0607cd14ce54198d3dd51f10162f0a1b6005d7e6` |
| English v5 above, local UINT8 | 2,144,332 | `8e096974e8878c135200cec0419869f9c3b2a734b7ebeaa3834d8fc0395c6b08` |

UINT8 used ONNX 1.17 opset conversion to 13, onnxslim 0.1.101 and ONNX Runtime 1.32 dynamic Conv and MatMul quantization. All four ran through the same Rust runtime.

DATA-16 should publish the unchanged English v5 file under `en_PP-OCRv5_mobile_rec_onnx`, version `3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b`, with its R2 URL and hash above. The [ONNX publisher](https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx) permits redistribution under [Apache-2.0 §4](https://www.apache.org/licenses/LICENSE-2.0#redistribution). Include the licence and preserve attribution and applicable notices. Cache the verified file for offline reads. PLAT-07 should package the CPU runtime with the app. The Mac build linked it statically. Check Windows DLL dependencies on a clean machine.

CI downloads the pinned export and checks SHA-256 before loading. Model traffic is 7,848,423 bytes per runner, 15,696,846 per ordinary Rust matrix and 23,545,269 on manual runs including macOS, excluding retries and build dependencies. LFS would store and transfer the same winning bytes per fresh checkout. The smallest candidate would cost 2,144,332 bytes per checkout but tests the wrong model. The pinned download depends on upstream availability only in CI. The committed 19,296-byte input is the resized `echo_ocr_digits_01` main value. To test offline, set `OCR_MODEL` to the local file and run `cargo test --locked -p wuwakit-vision --test ocr -- --ignored`.
