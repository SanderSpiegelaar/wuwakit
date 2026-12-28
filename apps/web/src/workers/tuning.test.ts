import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  initSync,
  Session,
} from "../../../../crates/wuwa-wasm/pkg/wuwakit_wasm";
import { example, percent, sample } from "./tuning-example";

test("the public +15 sample matches the account-free Rust result for both Crit targets", () => {
  initSync({
    module: readFileSync(
      new URL(
        "../../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
        import.meta.url
      )
    ),
  });
  const session = new Session(
    readFileSync(
      new URL("../../public/site/tuning-4.0.json", import.meta.url),
      "utf8"
    )
  );
  try {
    expect(example).toEqual({
      level: 15,
      current: ["atk_pct", "energy_regen", "basic_dmg"],
      wanted: ["crit_rate", "crit_dmg"],
    });
    const result = session.tuningOdds(JSON.stringify(example));
    expect(result).toEqual(sample);
    expect(percent.format(result.nextTune.atLeastOne)).toBe("20%");
    expect(percent.format(result.allRemaining.atLeastOne)).toBe("37.8%");
  } finally {
    session.free();
  }
});
