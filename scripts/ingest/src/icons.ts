import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { Effect } from "effect";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import patch from "../patch.json";
import sources from "../sources.json";
import { BundleError } from "./bundle";
import type { loadTables } from "./cache";
import { cache } from "./cache";

const repositories = {
  alt3ri: "alt3ri/WW_Asset_Webp",
  tools_assets: "ryanbenson/wuthering-waves-assets",
};
type Source = keyof typeof repositories;
const gamePath =
  /^\/Game\/Aki\/UI\/(?<texture>UIResources\/(?:[\w-]+\/)+(?<name>[\w-]+))\.\k<name>$/u;
const punctuation = /[^a-zA-Z0-9]/gu;
const commit = /^[a-f0-9]{40}$/u;
export function webpPath(path: string) {
  const match = gamePath.exec(path)?.groups?.texture;
  if (!match) {
    throw new BundleError({ message: "Invalid game icon path" });
  }
  return `${match}.webp`;
}

type Entities = GameDataBundle["entities"];
type Rows = Effect.Success<typeof loadTables>["rows"];
interface Icon {
  bytes: number;
  height: number;
  key: string;
  source: Source;
  width: number;
}
interface Owner {
  assetKeys: string[];
  names: { en?: string };
}
export function iconPlan(entities: Entities, rows: Rows) {
  const plan: {
    id: string;
    owner: Owner;
    paths: Record<string, string | undefined>;
    fallback?: string;
  }[] = [];
  function add(
    id: string,
    owner: Owner,
    paths: Record<string, string | undefined>,
    folder?: string,
    ext = "webp"
  ) {
    const name = owner.names.en?.replace(punctuation, "");
    plan.push({
      id,
      owner,
      paths,
      fallback: folder && name ? `${folder}${name}.${ext}` : undefined,
    });
  }
  for (const { id, entity } of entities.resonators) {
    const {
      RoleHeadIconLarge,
      RoleHeadIconCircle,
      RoleHeadIconBig,
      RoleHeadIcon,
    } = rows["role/roleinfo"].find((r) => r.Id === id) ?? {};
    add(
      entity.slug,
      entity,
      { RoleHeadIconLarge, RoleHeadIconCircle, RoleHeadIconBig, RoleHeadIcon },
      "images/",
      "png"
    );
  }
  for (const { id, entity } of entities.sonatas) {
    const { FetterElementPath, AimModelElementPath } =
      rows["phantom/phantomfettergroup"].find((r) => r.Id === id) ?? {};
    add(
      entity.slug,
      entity,
      { FetterElementPath, AimModelElementPath },
      "images/echoes/sets/"
    );
  }
  for (const { id, entity } of entities.items) {
    add(entity.slug, entity, {
      Icon: rows["item/iteminfo"].find((r) => r.Id === id)?.Icon,
    });
  }
  function art({
    Icon,
    IconMiddle,
    IconSmall,
    IconBig,
  }: {
    Icon?: string;
    IconMiddle?: string;
    IconSmall?: string;
    IconBig?: string;
  } = {}) {
    return { Icon, IconMiddle, IconSmall, IconBig };
  }
  for (const { id, entity } of entities.weapons) {
    add(
      entity.slug,
      entity,
      art(rows["weapon/weaponconf"].find((r) => r.ItemId === id)),
      "images/weapons/",
      "png"
    );
  }
  const monsters = rows["phantom/phantomitem"].filter(
    (r) => r.PhantomType === 1
  );
  for (const { id, entity, phantoms } of entities.echoes) {
    add(
      entity.slug,
      entity,
      art(monsters.find((r) => !r.ParentMonsterId && r.MonsterId === id)),
      "images/echoes/"
    );
    // normalizeEchoes appends variants in table order.
    const variants = monsters.filter((r) => r.ParentMonsterId === id);
    for (const [index, owner] of phantoms.entries()) {
      add(
        `${entity.slug}/phantom-${index}`,
        owner,
        art(variants[index]),
        "images/echoes/"
      );
    }
  }
  return plan;
}

type Inspect = (
  bytes: Buffer
) => Promise<{ width: number; height: number; format: string }>;
const validIcon = async (path: string, bytes: Buffer, inspect: Inspect) => {
  const { width, height, format } = await inspect(bytes);
  if (!(path.endsWith(`.${format}`) && width && height)) {
    throw new Error("Invalid icon");
  }
  return { width, height, format };
};
const download = async (source: Source, path: string, inspect: Inspect) => {
  const pin = patch[source];
  if (!commit.test(pin)) {
    throw new Error("Invalid icon pin");
  }
  const file = `${cache}/${pin}/${path}`;
  const cached = await readFile(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") {
      throw error;
    }
    return null;
  });
  if (cached) {
    if (!cached.length) {
      return null;
    }
    try {
      await validIcon(path, cached, inspect);
      return cached;
    } catch {
      // Refetch invalid cached positives.
    }
  }
  const response = await fetch(
    "https://raw.githubusercontent.com/" +
      repositories[source] +
      "/" +
      pin +
      "/" +
      path,
    { redirect: "error", signal: AbortSignal.timeout(30_000) }
  );
  if (response.status !== 404 && response.status !== 200) {
    throw new Error(`Icon HTTP ${response.status}`);
  }
  const bytes =
    response.status === 404 ? null : Buffer.from(await response.arrayBuffer());
  if (bytes && !bytes.length) {
    throw new Error("Empty icon");
  }
  if (bytes) {
    // Never cache a broken or wrong-format image.
    await validIcon(path, bytes, inspect);
  }
  await mkdir(file.slice(0, file.lastIndexOf("/")), { recursive: true });
  // A half-written file would count as cached, and an empty one as a 404.
  const temp = `${file}.${crypto.randomUUID()}`;
  await writeFile(temp, bytes ?? "");
  await rename(temp, file);
  return bytes;
};
export const resolveIcons = Effect.fnUntraced(function* (
  plan: ReturnType<typeof iconPlan>,
  dir: string,
  inspect: Inspect,
  get = download,
  credits: Record<string, unknown> = sources
) {
  const files = new Map<string, Promise<Icon | null>>();
  // Inspecting decodes the image, so reuse the result from the download.
  const inspected = new WeakMap<Buffer, ReturnType<Inspect>>();
  const once: Inspect = (bytes) => {
    const result = inspected.get(bytes) ?? inspect(bytes);
    inspected.set(bytes, result);
    return result;
  };
  function load(source: Source, path: string) {
    const credit = credits[source];
    if (typeof credit !== "string" || !credit.trim()) {
      return null;
    }
    const existing = files.get(path);
    if (existing) {
      return existing;
    }
    const pending = (async () => {
      const data = await get(source, path, once);
      if (!data) {
        return null;
      }
      const { width, height, format } = await validIcon(path, data, once);
      const key =
        "icons/" +
        createHash("sha256").update(data).digest("hex") +
        "." +
        format;
      await writeFile(`${dir}/${key}`, data);
      return { key, source, width, height, bytes: data.length };
    })();
    files.set(path, pending);
    return pending;
  }
  yield* Effect.tryPromise({
    try: () => mkdir(`${dir}/icons`, { recursive: true }),
    catch: () => new BundleError({ message: "Cannot create icon folder" }),
  });
  return yield* Effect.forEach(
    plan,
    ({ id, owner, paths, fallback }) =>
      Effect.tryPromise({
        try: async () => {
          const missing: string[] = [];
          const assets: (Icon & {
            field: string;
          })[] = [];
          for (const [field, path] of Object.entries(paths)) {
            // biome-ignore lint/performance/noAwaitInLoops: one request per worker keeps the six-request limit.
            const asset = path && (await load("alt3ri", webpPath(path)));
            if (asset) {
              assets.push({ field, ...asset });
            } else {
              missing.push(field);
            }
          }
          if (missing.length && fallback) {
            const asset = await load("tools_assets", fallback);
            if (asset) {
              assets.push({ field: "fallback", ...asset });
            }
          }
          owner.assetKeys = [...new Set(assets.map((a) => a.key))];
          return { id, missing, assets };
        },
        catch: (error) =>
          new BundleError({ message: `${id}: ${String(error)}` }),
      }),
    { concurrency: 6 }
  );
});
