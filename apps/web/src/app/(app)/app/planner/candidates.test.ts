import { expect, test } from "vitest";
import gear from "../../../../../../../crates/wuwa-wasm/tests/parity/account.json";
import type { WosDocument } from "../../../../../../../packages/shared-types/src/generated/WosDocument";
import { candidates } from "./candidates";

test("snapshot gaps skip only the affected Echo and count it once", () => {
  const { echoes } = gear as WosDocument;
  const [a, b] = echoes;
  if (!(a && b)) {
    throw new Error("Missing Echo fixture");
  }
  const gap = {
    record: { kind: "echo" as const, id: a.instanceId },
    path: "sonataId",
    code: "UNKNOWN_PATCH_ID" as const,
  };
  expect(
    candidates(echoes, new Set(echoes.map((e) => e.echoId)), [gap, gap])
  ).toEqual({ ids: [b.instanceId], skipped: 1 });
});
