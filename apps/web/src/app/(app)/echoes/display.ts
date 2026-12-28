import { Option, Schema } from "effect";
import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import type { StatRoll } from "../../../../../../packages/shared-types/src/generated/StatRoll";

const decode = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      entity: Schema.Struct({
        names: Schema.Struct({ en: Schema.optional(Schema.String) }),
        assetKeys: Schema.optional(Schema.Array(Schema.String)),
      }),
    })
  )
);

export function catalog(rows: { gameId: number; payloadJson: string }[]) {
  return new Map(
    rows.map(({ gameId, payloadJson }) => [
      gameId,
      Option.getOrUndefined(decode(payloadJson))?.entity,
    ])
  );
}

const iconPath = /^icons\/[\w.-]+$/u;

export function iconUrl(
  bundleUrl: string | undefined,
  key: string | undefined
) {
  if (!(bundleUrl && key && iconPath.test(key))) {
    return;
  }
  const url = URL.parse(key, bundleUrl);
  if (url?.protocol === "https:" || url?.protocol === "http:") {
    return url.href;
  }
}

const suffix = /_(?:flat|pct)$/u;
const percent = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
  roundingMode: "trunc",
});

export function statParts({ key, value }: StatRoll) {
  const name = key.replace(suffix, "").replaceAll("_", " ").toUpperCase();
  return [
    name,
    key.endsWith("_flat") ? value : `${percent.format(value)}%`,
  ] as const;
}

export function stat(roll: StatRoll) {
  return statParts(roll).join(" ");
}

export function owner(
  id: EchoItem["equippedBy"],
  names: ReturnType<typeof catalog>
) {
  if (id === undefined) {
    return "Unknown";
  }
  return id === null ? "None" : names.get(id)?.names.en || `#${id}`;
}

export function substats(rolls: EchoItem["substats"]) {
  if (!rolls) {
    return "Unknown";
  }
  return rolls.map(stat).join(" · ") || "None";
}

export function flag(value: boolean | undefined) {
  if (value === undefined) {
    return "Unknown";
  }
  return value ? "Yes" : "No";
}
