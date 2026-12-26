// Effect HTTP and filesystem APIs are pinned to 4.2.2.
// @effect-diagnostics unstableApiUsage:off
import {
  Data,
  Effect,
  FileSystem,
  Option,
  Predicate,
  Result,
  Schema,
} from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import patch from "../patch.json";
import { fetchConfig } from "./env";
import { tables } from "./tables";

class UpstreamError extends Data.TaggedError("UpstreamError")<{
  message: string;
}> {}
const gamePattern = /Game Version:\s*(?<version>\d+\.\d+\.\d+)(?=<|\s|$)/u;
const resourcePattern =
  /Resource Version:\s*(?<version>\d+\.\d+\.\d+)(?=<|\s|$)/u;
const sha = Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}$/u));
const pins = Schema.Struct({ arikatsu: sha, wuthering_tools: sha });
const textPath = "Textmaps/en/multi_text/MultiText.json";
const textRow = Schema.Struct({ Id: Schema.String, Content: Schema.String });
const parseRows = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.NonEmptyArray(Schema.Unknown))
);

export const decodeTable = Effect.fnUntraced(function* <T>(
  name: string,
  schema: Schema.ConstraintDecoder<T>,
  body: string
) {
  const rows = yield* parseRows(body).pipe(
    Effect.mapError(
      (error) => new UpstreamError({ message: `${name}: ${error.message}` })
    )
  );
  const decode = Schema.decodeUnknownResult(schema);
  const output: T[] = [];
  for (const [index, input] of rows.entries()) {
    const result = decode(input);
    if (Result.isFailure(result)) {
      const id = Predicate.isObject(input)
        ? (input.Id ??
          input.ItemId ??
          input.Quality ??
          input.Rare ??
          input.Level)
        : undefined;
      return yield* new UpstreamError({
        message: `${name} row ${id ?? `#${index + 1}`}: ${result.failure.message}`,
      });
    }
    output.push(result.success);
  }
  return output;
});

export const resolveText = (texts: ReadonlyMap<string, string>, key: string) =>
  Effect.fromNullishOr(texts.get(key)).pipe(
    Effect.mapError(
      () =>
        new UpstreamError({ message: `${textPath}: missing text key ${key}` })
    )
  );

export const checkVersion = (readme: string) => {
  const game = readme.match(gamePattern)?.groups?.version;
  const resource = readme.match(resourcePattern)?.groups?.version;
  return game === patch.gameVersion &&
    game.startsWith(`${patch.patch}.`) &&
    resource === patch.resourceVersion
    ? Effect.void
    : Effect.fail(
        new UpstreamError({
          message: `README.md: expected game ${patch.gameVersion}, resource ${patch.resourceVersion}, got ${game}, ${resource}`,
        })
      );
};

export const cachedFile = Effect.fn("cachedFile")(function* <T, E>(
  root: string,
  repo: string,
  commit: string,
  path: string,
  validate: (body: string) => Effect.Effect<T, E>
) {
  const fs = yield* FileSystem.FileSystem;
  const file = `${root}/${commit}/${path}`;
  if (yield* fs.exists(file)) {
    return {
      downloaded: false,
      value: yield* validate(yield* fs.readFileString(file)),
    };
  }
  const { githubToken } = yield* fetchConfig;
  const request = HttpClientRequest.get(
    `https://raw.githubusercontent.com/${repo}/${commit}/${path}`
  );
  const client = HttpClient.filterStatus(
    yield* HttpClient.HttpClient,
    (status) => status === 200
  );
  const response = yield* client.execute(
    Option.isSome(githubToken)
      ? HttpClientRequest.bearerToken(request, githubToken.value)
      : request
  );
  const body = yield* response.text;
  const value = yield* validate(body);
  const directory = file.slice(0, file.lastIndexOf("/"));
  yield* fs.makeDirectory(directory, { recursive: true });
  const temporary = yield* fs.makeTempFileScoped({ directory });
  yield* fs.writeFileString(temporary, body);
  yield* fs.rename(temporary, file);
  return { downloaded: true, value };
}, Effect.scoped);

const toolPaths = [
  "src/characters/Augusta/frames.ts",
  "src/characters/Mortefi/frames.ts",
  "src/characters/Verina/frames.ts",
  "src/echoes/stats.ts",
  "src/echoes/substatRollRates.ts",
];

export const fetchPatch = Effect.fn("fetchPatch")(function* (root: string) {
  const { arikatsu, wuthering_tools } = yield* Schema.decodeEffect(pins)(patch);
  const data = "Arikatsu/WutheringWaves_Data";
  const readme = yield* cachedFile(
    root,
    data,
    arikatsu,
    "README.md",
    checkVersion
  );
  const texts = yield* cachedFile(root, data, arikatsu, textPath, (body) =>
    decodeTable(textPath, textRow, body).pipe(
      Effect.map((rows) => new Map(rows.map((r) => [r.Id, r.Content])))
    )
  );
  const { "role/roleinfo": roleSchema, ...otherTables } = tables;
  const roles = yield* cachedFile(
    root,
    data,
    arikatsu,
    "BinData/role/roleinfo.json",
    (body) => decodeTable("role/roleinfo", roleSchema, body)
  );
  for (const id of [1306, 1204, 1503]) {
    const role = roles.value.find((r) => r.Id === id);
    if (!role) {
      return yield* new UpstreamError({
        message: `role/roleinfo: missing row ${id}`,
      });
    }
    yield* resolveText(texts.value, role.Name);
  }
  const downloads = yield* Effect.forEach(
    Object.entries(otherTables),
    ([name, schema]) =>
      cachedFile(root, data, arikatsu, `BinData/${name}.json`, (body) =>
        Effect.asVoid(decodeTable<unknown>(name, schema, body))
      ),
    { concurrency: 3 }
  );
  const tools = yield* Effect.forEach(toolPaths, (path) =>
    cachedFile(
      root,
      "ryanbenson/wuthering-waves-optimizer",
      wuthering_tools,
      path,
      Schema.decodeUnknownEffect(Schema.NonEmptyString)
    )
  );
  const files = [readme, texts, roles, ...downloads, ...tools];
  return {
    files: files.length,
    requests: files.filter((f) => f.downloaded).length,
  };
});
