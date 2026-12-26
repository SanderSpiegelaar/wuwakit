# Publishing game data

Run commands from the repository root. Keep every published version under `dist/` for local reads and rollback. A version belongs to one hash. If the bytes change, increment the publication number.

## Dev and rollback

1. Create a private R2 bucket such as `wuwakit-assets-dev`. Leave public access and r2.dev off. Create an Object Read & Write token scoped to this bucket.
2. On the dev Convex deployment with the ingest routes installed, set a fresh `INGEST_API_SECRET`. Copy the ingest package's `.env.example` to `.env` in the same directory. Fill the unprefixed fields with the dev HTTPS Convex site URL, the same secret, R2 account ID, bucket name and token credentials. Set `R2_PUBLIC_URL=http://127.0.0.1:8787`. Leave production fields empty.
3. Run `bun run ingest:dry-run` and review the changes and coverage in `dist/4.0.8-1/report.json`. Keep the report, its checksum and the bundle together.
4. Start `bun run ingest:serve` in a separate terminal. It serves only matching hash paths on loopback. Run `bun run ingest:publish`. The command checks both the private R2 download and the local HTTP copy before writing Convex rows.
5. Open the dev site's `/api/manifest/latest` on the Convex site URL. Confirm version `4.0.8-1`. From a page on `http://localhost:3000`, run the following in the browser console with the manifest's public URL and hash substituted.

   ```js
   const response = await fetch("<gameDataUrl>");
   const data = await response.arrayBuffer();
   const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
   console.assert(response.ok && digest.toHex() === "<gameDataHash>");
   ```

6. In `scripts/ingest/patch.json`, set `previousVersion` to `4.0.8-1` and `version` to `4.0.8-2`. Repeat the dry run, review, publish and browser check for the second version. If a second version already exists, use its actual number.
7. Run `bun run ingest:activate 4.0.8-1`. Repeat step 5 and check the original URL and hash. Restore the second active version with `bun run ingest:activate 4.0.8-2` if desired. Keep the local server running while using dev.

## Production setup

1. Create a separate `wuwakit-assets` bucket with a separate bucket-scoped token. Connect `cdn.wuwakit.com`, apply [the dashboard CORS policy](cors.json) and set a Cloudflare Cache Rule for hashed paths under `/game-data/` on that host. Allow caching successful responses for one year. Keep errors uncached.
2. Set a separate secret on production Convex. Fill only the `PROD_` fields for production, including `PROD_R2_PUBLIC_URL=https://cdn.wuwakit.com`. Keep dev and production deployments and buckets distinct.
3. Confirm credits and permissions in `sources.json`. The `allowed` list covers the two pinned inputs, WuwaLAB frames and Kuro data. New odds or drop sources also require explicit inclusion. Review a new dry run before releasing.
4. Only after release approval, run `bun run ingest:publish --prod --confirm-production=4.0.8-1` with the exact current version. Rollback uses `bun run ingest:activate 4.0.8-1 --prod --confirm-production=4.0.8-1` with the selected published version in both places.

If activation loses every reply, check `/api/manifest/latest` before retrying. The server may already have committed the switch. Repeating the same command is safe.
