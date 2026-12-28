import { expect, test } from "vitest";
import { validate_diagnostic } from "../../../../crates/wuwa-wasm/pkg/wuwakit_wasm.js";
import type { AccountDiagnostic } from "../../../../packages/shared-types/src/generated/AccountDiagnostic";
import fixture from "../../../../tests/golden/diagnostic/complete.json";
import "../../e2e/wasm";
import { diagnostic, estimatedTokens } from "./diagnostic";

const complete = fixture as AccountDiagnostic;
const slugs = new Map([
  [1, "spark"],
  [1306, "target"],
]);
const fields = {
  farming: ["waveplateRoiRanking", "budget"],
  cleanup: ["topUnrolledEchoCandidates"],
  pulls: ["conveneState", "roster", "confirmedBanners", "relevantMetaGuides"],
  endgame: [
    "activeEndgame",
    "squadDiagnostics",
    "builds",
    "relevantMetaGuides",
  ],
};
const forbidden = {
  userId: "MARKER",
  token: "MARKER",
  apiKey: "MARKER",
  rawLogs: "MARKER",
  screenshot: "MARKER",
  pullHash: "MARKER",
  inventory: "MARKER",
};
function mark(value: unknown) {
  if (!value || typeof value !== "object") {
    return;
  }
  for (const entry of Object.values(value)) {
    mark(entry);
  }
  if (!(Array.isArray(value) || "demo" in value)) {
    Object.assign(value, forbidden);
  }
}

for (const action of ["farming", "cleanup", "endgame", "pulls"] as const) {
  test(`${action} sends only selected fields and validates in Rust`, () => {
    const input = structuredClone(complete);
    mark(input);
    const { data, missing } = diagnostic(action, input, slugs);
    expect(missing).toEqual([]);
    expect(Object.keys(data).sort()).toEqual(
      ["schemaVersion", "patch", "coverage", ...fields[action]].sort()
    );
    expect(JSON.stringify(data)).not.toContain("MARKER");
    expect(estimatedTokens(data)).toBeLessThanOrEqual(4500);
    validate_diagnostic(JSON.stringify(data));
  });
}
test("a single imported card keeps its missing Forte and needs an active cycle", () => {
  const input = {
    ...complete,
    squadDiagnostics: undefined,
    builds: complete.builds?.map((row) => ({
      ...row,
      unknownFields: ["forte.normal"],
    })),
  };
  const { data, missing } = diagnostic("endgame", input);
  expect(missing).toEqual([]);
  expect(data.builds).toEqual(input.builds);
  expect(data.squadDiagnostics).toBeUndefined();
  validate_diagnostic(JSON.stringify(data));
  expect(
    diagnostic("endgame", { ...input, activeEndgame: {} }).missing
  ).toEqual(["activeEndgame"]);
});
test("gaps and a confirmed empty schedule survive, unrelated and old guides do not", () => {
  const guide = complete.relevantMetaGuides?.[0];
  if (!guide) {
    throw new Error("Missing guide");
  }
  const { data, missing } = diagnostic(
    "pulls",
    {
      ...complete,
      confirmedBanners: [],
      relevantMetaGuides: [
        guide,
        { ...guide, patchVersion: "old" },
        { ...guide, resonatorSlug: "other" },
        { ...guide, resonatorSlug: "target" },
      ],
    },
    slugs
  );
  expect(missing).toEqual([]);
  expect(data.coverage.poolsWithGaps).toEqual([1]);
  expect(data.confirmedBanners).toEqual([]);
  expect(data.relevantMetaGuides?.map((g) => g.resonatorSlug)).toEqual([
    "spark",
    "target",
  ]);
  expect(
    diagnostic("pulls", { ...complete, confirmedBanners: undefined }).missing
  ).toEqual(["confirmedBanners"]);
});
test("large rankings and guides are shortened with disclosure", () => {
  for (const action of ["farming", "pulls"] as const) {
    const key =
      action === "farming" ? "waveplateRoiRanking" : "relevantMetaGuides";
    const { data } = diagnostic(
      action,
      { ...complete, [key]: new Array(130).fill(complete[key]?.[0]) },
      slugs
    );
    expect(data.coverage.truncatedFields).toEqual([key]);
    expect(estimatedTokens(data)).toBeGreaterThanOrEqual(2500);
    expect(estimatedTokens(data)).toBeLessThanOrEqual(4500);
    validate_diagnostic(JSON.stringify(data));
  }
});
test("missing calculations disable their actions", () => {
  const { patch, schemaVersion, coverage } = complete;
  const empty = { patch, schemaVersion, coverage };
  expect(diagnostic("farming", empty).missing).toEqual([
    "waveplateRoiRanking",
    "budget",
  ]);
  expect(diagnostic("cleanup", empty).missing).toEqual([
    "topUnrolledEchoCandidates",
  ]);
});
