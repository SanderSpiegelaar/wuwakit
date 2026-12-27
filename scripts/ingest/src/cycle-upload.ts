import { configuredUpload } from "./batch-upload";
import { runCycles } from "./cycles";

if (import.meta.main) {
  await runCycles(await configuredUpload("cycles", process.argv.slice(2)));
}
