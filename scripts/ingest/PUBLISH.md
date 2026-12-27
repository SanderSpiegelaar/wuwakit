# Publishing game data

Run commands from the repository root. Keep every published version under `dist/` for local reads and rollback. A version belongs to one hash. If the bytes change, increment the publication number.

## Icons and scanner input

Keep the published `dist/4.0.8-1/game-data.json` for comparison. The first icon build is `4.0.8-2`. `4.0.8-3` adds the Convene pools and servers. `4.0.8-4` adds the first Waveplate yields and the scanner files. `4.0.8-5` limits Augusta’s shield stacks while Glory’s Favor is locked; only code that knows `withoutInherentSkill` reads it. Never rebuild a published number with changed bytes.

Dry-run fetches referenced textures by path, six requests at most, with positive and 404 results cached by commit under `scripts/ingest/.cache/`. A missing primary variant appears in `report.json` even if a credited Wuthering Tools fallback exists. Network errors stop the build. Missing owners stop publication. Both icon sources have credit rows but **neither is production-allowed**. The owner must approve each used source in `sources.json` before production.

Resolve each relative URL with `new URL(assetKey, gameDataUrl)`. A key like `icons/<sha256>.webp` resolves under `/game-data/<version>/icons/` on loopback or the CDN. Both targets use the same bundle bytes. The first key is the preferred display image. Icons upload before the bundle and receive the same immutable write and download checks.

VIS-09 and DATA-16 should read `dist/<version>/icons/` using the current report's `icons[].assets[]` entries. Each provides the relative key, source, table field, pixel width and height, and byte count. Match `id` to the entity slug. `echo-<baseId>/phantom-<index>` indexes the base Echo's zero-based `phantoms` array. Multiple owners can share an image. Use the Rust tool for perceptual hashes.

| 4.0.8-2 art                  | Measured pixels                             |
| ---------------------------- | ------------------------------------------- |
| Echoes, Phantoms and weapons | 256×256, 160×160, 80×80, 732×392            |
| Resonator portraits          | 256×256 (square and circle), 152×152, 80×80 |
| Sonata emblems               | 76×76, 128×128                              |
| Materials                    | 256×256, 272×256                            |

Wreckborn Siren (6000234) lacks the 80×80 variant. Its other three images are available. The test image in `samples/icons/` is Sonata 8's emblem from alt3ri at commit `136df8c2c260797662aebbc2717dba735a09303d`, artwork © Kuro Games.

## Scanner refresh for an already published bundle

Use the original DATA-15 directory. The [English FP32 ONNX export](https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx/blob/3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b/README.md) is Apache-2.0. Keep it out of Git. The build checks its pinned SHA-256 and copies the licence and attribution beside it.

```sh
dir=dist/4.0.8-5
curl -fL https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx/resolve/3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b/inference.onnx -o "$dir/inference.onnx"
bun --no-env-file scripts/ingest/src/scanner.ts http://127.0.0.1:8787/
SCANNER_DIST="$PWD/$dir" OCR_MODEL="$PWD/$dir/inference.onnx" cargo test --release -p wuwakit-vision --test golden replay -- --nocapture
```

Review the four printed object keys and byte counts. The local server uses `scanner-keys.txt` to resolve the Rust-generated paths. Keep the public origin identical to the release configuration. For production build with `https://cdn.wuwakit.com/` instead and review the new manifest hash.

After owner approval for the model source, uploads and activation, start `bun run ingest:serve` for dev and run `bun --env-file=scripts/ingest/.env scripts/ingest/src/release.ts scanner`. Production requires the source approvals below and the additional flags `--prod --confirm-production=4.0.8-5`. The command rebuilds in memory, compares every staged file and checks the published bundle and reservation before any upload. It verifies all four downloads, sends all table rows again in case an earlier publication stopped halfway, and then upserts the full version row and activates. A later bundle-only replay retains these fields.

## Dev and rollback

1. Create a private R2 bucket such as `wuwakit-assets-dev`. Leave public access and r2.dev off. Create an Object Read & Write token scoped to this bucket.
2. On the dev Convex deployment with the ingest routes installed, set a fresh `INGEST_API_SECRET`. Copy the ingest package's `.env.example` to `.env` in the same directory. Fill the unprefixed fields with the dev HTTPS Convex site URL, the same secret, R2 account ID, bucket name and token credentials. Set `R2_PUBLIC_URL=http://127.0.0.1:8787`. Leave production fields empty.
3. Run `bun run ingest:dry-run` and review the changes and coverage in `dist/4.0.8-5/report.json`. Keep the report, its checksum and the bundle together.
4. Start `bun run ingest:serve` in a separate terminal. It serves only matching hash paths on loopback. Run `bun run ingest:publish`. The command checks both the private R2 download and the local HTTP copy before writing Convex rows.
5. Open the dev site's `/api/manifest/latest` on the Convex site URL. Confirm version `4.0.8-5`. From a page on `http://localhost:3000`, run the following in the browser console with the manifest's public URL and hash substituted.

   ```js
   const response = await fetch("<gameDataUrl>");
   const data = await response.arrayBuffer();
   const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
   console.assert(response.ok && digest.toHex() === "<gameDataHash>");
   ```

6. Run `bun run ingest:activate 4.0.8-4`. Repeat step 5 and check the original URL and hash. Restore the newer version with `bun run ingest:activate 4.0.8-5` if desired. Keep the local server running while using dev.

## Production setup

1. Create a separate `wuwakit-assets` bucket with a separate bucket-scoped token. Connect `cdn.wuwakit.com`, apply [the dashboard CORS policy](cors.json) and set a Cloudflare Cache Rule for hashed paths under `/game-data/` on that host. Allow caching successful responses for one year. Keep errors uncached.
2. Set a separate secret on production Convex. Fill only the `PROD_` fields for production, including `PROD_R2_PUBLIC_URL=https://cdn.wuwakit.com`. Keep dev and production deployments and buckets distinct.
3. Confirm credits and permissions in `sources.json`. The `allowed` list covers the two pinned inputs, WuwaLAB frames and Kuro data. New odds or drop sources also require explicit inclusion. Review a new dry run before releasing.
4. Only after release approval, run `bun run ingest:publish --prod --confirm-production=4.0.8-5` with the exact current version. Rollback uses `bun run ingest:activate 4.0.8-4 --prod --confirm-production=4.0.8-4` with the selected published version in both places.

If activation loses every reply, check `/api/manifest/latest` before retrying. The server may already have committed the switch. Repeating the same command is safe.
