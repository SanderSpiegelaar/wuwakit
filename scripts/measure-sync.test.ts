import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, expect, test, vi } from "vitest";
import { main } from "./measure-sync.mjs";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawn }));
afterEach(() => {
  vi.restoreAllMocks();
  spawn.mockReset();
});

test("rejects a production URL before starting the CLI", async () => {
  await expect(main(["https://prod.convex.cloud"])).rejects.toThrow(
    "Only hearty-robin"
  );
  expect(spawn).not.toHaveBeenCalled();
});

test.each([true, false])(
  "watches every page and cleans up after edit (failure=%s)",
  async (fail) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const output = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const phases: string[] = [];
    const refresh: (() => void)[] = [];
    const kill = vi.fn();
    const metrics = Object.fromEntries(
      [
        "databaseQueries",
        "documentsRead",
        "documentsWritten",
        "bytesRead",
        "bytesWritten",
      ].map((key) => [key, { used: 1, remaining: 99 }])
    );
    spawn.mockImplementation((_, args) => {
      const { cursor, numItems, phase } = JSON.parse(args[2]);
      const stdout = new PassThrough();
      const child = Object.assign(new EventEmitter(), { stdout, kill });
      queueMicrotask(() => {
        if (numItems) {
          const next = Number(cursor) + numItems;
          const emit = (locked: boolean) =>
            stdout.write(
              `${JSON.stringify(JSON.stringify({ cursor: next === 3000 ? null : String(next), locked, metrics, count: numItems }))}\n`
            );
          emit(true);
          if (cursor === null) {
            refresh.push(() => emit(false));
          }
          return;
        }
        phases.push(phase);
        if (phase === "edit") {
          for (const emit of refresh) {
            emit();
          }
        }
        stdout.end(
          JSON.stringify({
            deploymentClass: "test",
            samples: [
              {
                operation: phase === "import" ? "import" : "diff",
                count: 500,
                metrics,
                ms: 1,
              },
            ],
          })
        );
        child.emit("close", phase === "edit" && fail ? 1 : 0);
      });
      return child;
    });
    const result = main(["hearty-robin-567"]);
    expect(await result.catch((error: Error) => error.message)).toBe(
      fail ? "edit failed" : undefined
    );
    expect(
      output.mock.calls.some(([line]) => line.includes("Refresh 500"))
    ).toBe(!fail);
    expect(phases).toEqual(
      fail
        ? ["cleanup", "upload", "edit", "cleanup"]
        : ["cleanup", "upload", "edit", "import", "cleanup"]
    );
    expect(kill).toHaveBeenCalledTimes(48);
  }
);
