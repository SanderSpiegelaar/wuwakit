// bun --no-env-file scripts/ingest/src/guide-dry-run.ts [game-data.json]
import { readFileSync } from "node:fs";
import patch from "../patch.json";
import { guides } from "./guides";

const path = process.argv[2] ?? `dist/${patch.version}/game-data.json`;
const bundle = JSON.parse(readFileSync(path, "utf8"));
console.log(JSON.stringify(guides(bundle.entities), null, 2));
