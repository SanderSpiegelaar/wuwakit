import type { UnknownField } from "../../../../../../../packages/shared-types/src/generated/UnknownField";
import type { WosDocument } from "../../../../../../../packages/shared-types/src/generated/WosDocument";
import { missingChance } from "../../echoes/build-chance";
export function candidates(
  echoes: WosDocument["echoes"],
  known: Set<number>,
  issues: UnknownField[]
) {
  const invalid = new Set(
    issues.flatMap(({ record }) => (record.kind === "echo" ? [record.id] : []))
  );
  const ids: string[] = [];
  let skipped = 0;
  for (const echo of echoes) {
    if (invalid.has(echo.instanceId)) {
      skipped += 1;
      continue;
    }
    if (!missingChance(echo, known)) {
      ids.push(echo.instanceId);
    }
  }
  return { ids, skipped };
}
