// Effect HTTP and filesystem APIs are pinned to 4.2.2.
// @effect-diagnostics unstableApiUsage:off
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { ConfigProvider, Effect, FileSystem, Result, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { expect, test } from "vitest";
import patch from "../patch.json";
import { tables } from "./tables";
import { cachedFile, checkVersion, decodeTable, resolveText } from "./upstream";

const renamedField = /phantom\/phantomexpitem row 36000001:.*"Exp"/su;

test("reports the table, row ID and original field after a rename", async () => {
  const name = "phantom/phantomexpitem";
  await expect(
    Effect.runPromise(
      decodeTable(name, tables[name], '[{"ItemId":36000001,"Experience":500}]')
    )
  ).rejects.toThrow(renamedField);
});

test("ignores new fields", async () => {
  const name = "role/roleexpitem";
  expect(
    await Effect.runPromise(
      decodeTable(name, tables[name], '[{"Id":42,"BasicExp":500,"New":0}]')
    )
  ).toEqual([{ Id: 42, BasicExp: 500 }]);
});

test("reports missing English keys", async () => {
  await expect(
    Effect.runPromise(resolveText(new Map(), "RoleInfo_1306_Name"))
  ).rejects.toThrow("RoleInfo_1306_Name");
});

test.each([
  ["0.0.0", patch.resourceVersion],
  [patch.gameVersion, "0.0.0"],
])(
  "rejects mismatched game or resource version %s / %s",
  async (game, resource) => {
    await expect(
      Effect.runPromise(
        checkVersion(
          `Game Version: ${game}</br>\nResource Version: ${resource}</br>`
        )
      )
    ).rejects.toThrow("README.md");
  }
);

test("an interrupted body leaves no file, and a successful retry is cached", async () => {
  let requests = 0;
  const client = HttpClient.make((request, url) => {
    requests += 1;
    expect(url.pathname).toBe(`/owner/repo/${patch.arikatsu}/file`);
    const body =
      requests === 1
        ? new ReadableStream({
            start(controller) {
              controller.error(new Error("interrupted"));
            },
          })
        : "complete";
    return Effect.succeed(
      HttpClientResponse.fromWeb(request, new Response(body))
    );
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ directory: "." });
      const read = cachedFile(
        root,
        "owner/repo",
        patch.arikatsu,
        "file",
        Schema.decodeUnknownEffect(Schema.NonEmptyString)
      );
      expect(Result.isFailure(yield* Effect.result(read))).toBe(true);
      expect(yield* fs.readDirectory(root)).toEqual([]);
      expect(yield* read).toEqual({ downloaded: true, value: "complete" });
      expect(yield* read).toEqual({ downloaded: false, value: "complete" });
      expect(requests).toBe(2);
    }).pipe(
      Effect.scoped,
      Effect.provide(NodeFileSystem.layer),
      Effect.provideService(HttpClient.HttpClient, client),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromEnv({ env: {} })
      )
    )
  );
});
