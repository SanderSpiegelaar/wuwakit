import { expect, test } from "@effect/vitest";
import { catalog, flag, iconUrl, owner, stat, substats } from "./display";

test("observations distinguish unknown, confirmed empty and present values", () => {
  const names = catalog([
    {
      gameId: 1,
      payloadJson: JSON.stringify({ entity: { names: { en: "Rover" } } }),
    },
  ]);
  expect([
    owner(undefined, names),
    owner(null, names),
    owner(1, names),
    owner(42, names),
  ]).toEqual(["Unknown", "None", "Rover", "#42"]);
  expect([
    substats(undefined),
    substats([]),
    substats([{ key: "crit_rate", value: 8.6 }]),
  ]).toEqual(["Unknown", "None", "CRIT RATE 8.6%"]);
  expect([flag(undefined), flag(false), flag(true)]).toEqual([
    "Unknown",
    "No",
    "Yes",
  ]);
  expect(stat({ key: "atk_flat", value: 40 })).toBe("ATK 40");
  expect(stat({ key: "crit_rate", value: 12.15 })).toBe("CRIT RATE 12.1%");
});

test("only published icons resolve relative to the active manifest", () => {
  const manifest = "https://assets.example/4.0/scanner-manifest.json";
  expect(iconUrl(manifest, "icons/a.webp")).toBe(
    "https://assets.example/4.0/icons/a.webp"
  );
  expect(iconUrl(undefined, "icons/a.webp")).toBeUndefined();
  expect(iconUrl(manifest, undefined)).toBeUndefined();
  expect(iconUrl(manifest, "https://other.example/a.webp")).toBeUndefined();
});
