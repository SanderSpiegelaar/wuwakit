import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "watch-ci-"));
});
afterEach(() => rmSync(dir, { recursive: true }));

// The fake gh prints one line of a run's file per poll and repeats the last. "error" is a failed lookup.
function watch(runs: Record<string, string[]>) {
  const bin = join(dir, "bin");
  mkdirSync(bin);
  for (const [run, states] of Object.entries(runs)) {
    writeFileSync(join(dir, run), `${states.join("\n")}\n`);
  }
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash
echo >> "${dir}/$3.polls"
n=$(wc -l < "${dir}/$3.polls")
state=$(head -n "$n" "${dir}/$3" | tail -n 1)
[ "$state" != error ] || exit 1
echo "$state"
`
  );
  chmodSync(join(bin, "gh"), 0o755);
  const { status, stdout } = spawnSync(
    "bash",
    ["scripts/watch-ci.sh", ...Object.keys(runs)],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        WATCH_CI_INTERVAL: "0",
      },
      timeout: 4000,
    }
  );
  return { status, stdout };
}

test("a failed run ends the wait while another run is pending", () => {
  const result = watch({ "1": ["waiting"], "2": ["waiting", "failed"] });
  expect(result).toEqual({ status: 1, stdout: "2 failed\n" });
});

test("waits until every run succeeds and survives short lookup errors", () => {
  const errors = new Array<string>(4).fill("error");
  const result = watch({
    "1": ["success"],
    "2": [...errors, "waiting", ...errors, "success"],
  });
  expect(result).toEqual({ status: 0, stdout: "1 success\n2 success\n" });
});

test("gives up on a run it cannot read while another run is pending", () => {
  expect(watch({ "1": ["error"], "2": ["waiting"] }).status).toBe(2);
});
