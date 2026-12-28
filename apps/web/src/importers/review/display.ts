import { flag, stat } from "@/app/(app)/echoes/display";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { StatRoll } from "../../../../../packages/shared-types/src/generated/StatRoll";

const catalogs = {
  echoId: "echoes",
  weaponId: "weapons",
  resonatorId: "resonators",
  sonataId: "sonatas",
  equippedBy: "resonators",
} as const;
const identities = ["echoId", "weaponId", "resonatorId"];
const labels: Record<string, string> = {
  equippedBy: "Owner",
  equippedSlot: "Slot",
  sonataId: "Sonata",
};
const hidden = new Set(["instanceId", "fingerprint", ...identities]);

export function label(field: string) {
  return (
    labels[field] ??
    field.charAt(0).toUpperCase() + field.slice(1).replaceAll(/[A-Z]/gu, " $&")
  );
}

function plain(value: unknown): string {
  if (typeof value === "boolean") {
    return flag(value);
  }
  if (Array.isArray(value)) {
    return value.map(plain).join(", ") || "None";
  }
  if (value && typeof value === "object") {
    return "key" in value
      ? stat(value as StatRoll)
      : Object.entries(value)
          .map(([key, item]) => `${label(key)} ${plain(item)}`)
          .join(", ");
  }
  return String(value);
}

export function display(
  field: string,
  value: unknown,
  bundle: GameDataBundle | undefined
) {
  if (value === undefined) {
    return "Unknown";
  }
  if (value === null) {
    return "Unequipped";
  }
  if (field in catalogs) {
    const rows = bundle?.entities[catalogs[field as keyof typeof catalogs]];
    return (
      rows?.find((row) => row.id === value)?.entity.names.en || `#${value}`
    );
  }
  return plain(value);
}

export function visible(field: string) {
  return !hidden.has(field);
}

export function itemName(
  item: Record<string, unknown> | undefined,
  bundle: GameDataBundle | undefined
) {
  const field = identities.find((key) => item && key in item);
  return field ? display(field, item?.[field], bundle) : "Unknown";
}

export function describe(
  item: Record<string, unknown> | undefined,
  bundle: GameDataBundle | undefined
) {
  return [
    itemName(item, bundle),
    ...Object.entries(item ?? {})
      .filter(([field]) => visible(field))
      .map(
        ([field, value]) => `${label(field)} ${display(field, value, bundle)}`
      ),
  ].join(" · ");
}
