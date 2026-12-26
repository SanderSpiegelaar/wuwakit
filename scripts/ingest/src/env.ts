import { z } from "zod";

/** Parse `process.env` with this before any ingest work. Keys match `.env.example`. */
export const envSchema = z.object({
  CONVEX_SITE_URL: z.url(),
  INGEST_API_SECRET: z.string().min(1),
  R2_ACCOUNT_ID: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET_NAME: z.string().min(1),
  R2_PUBLIC_URL: z.url(),
  GITHUB_TOKEN: z.string().optional(),
});
