import type { Infer } from "convex/values";
import { v } from "convex/values";
import { literals, validate } from "convex-helpers/validators";
import type { ValidationCode } from "../packages/shared-types/src/generated/ValidationCode";

const mainOnly = literals(
  "healing_bonus",
  "glacio_dmg",
  "fusion_dmg",
  "electro_dmg",
  "aero_dmg",
  "spectro_dmg",
  "havoc_dmg"
);
const roll = v.object({
  key: v.union(
    mainOnly,
    literals(
      "hp_flat",
      "hp_pct",
      "atk_flat",
      "atk_pct",
      "def_flat",
      "def_pct",
      "crit_rate",
      "crit_dmg",
      "energy_regen",
      "basic_dmg",
      "heavy_dmg",
      "skill_dmg",
      "liberation_dmg"
    )
  ),
  value: v.number(),
});
export const statKey = roll.fields.key;
const number = v.optional(v.number());
const equippedBy = v.optional(v.union(v.number(), v.null()));
export const echoItem = v.object({
  instanceId: v.string(),
  echoId: v.number(),
  sonataId: number,
  cost: number,
  rarity: number,
  level: number,
  mainStat: v.optional(roll),
  substats: v.optional(v.array(roll)),
  fingerprint: v.optional(v.string()),
  equippedBy,
  equippedSlot: number,
  locked: v.optional(v.boolean()),
  discarded: v.optional(v.boolean()),
});
export const weaponItem = v.object({
  instanceId: v.string(),
  weaponId: v.number(),
  level: number,
  ascension: number,
  rank: number,
  equippedBy,
});
export const resonatorState = v.object({
  resonatorId: v.number(),
  level: number,
  ascension: number,
  resonanceChain: number,
  forte: v.optional(
    v.object({
      normal: number,
      skill: number,
      circuit: number,
      liberation: number,
      intro: number,
    })
  ),
  inherentSkills: v.optional(v.array(v.boolean())),
  minorNodes: v.optional(v.array(v.boolean())),
});

export const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
export const digest = /^[0-9a-f]{64}$/u;
export function uint(value: number | undefined, max = 255, min = 0) {
  return (
    value === undefined ||
    (Number.isInteger(value) && value >= min && value <= max)
  );
}
function validRoll({ value }: Infer<typeof roll>) {
  const scaled = value * 10;
  const rounded = Math.round(scaled);
  return (
    rounded > 0 &&
    Number.isSafeInteger(rounded) &&
    Math.abs(scaled - rounded) <= 1e-7
  );
}

type Issue = ValidationCode | undefined;

function substatError(item: Infer<typeof echoItem>, cap: number): Issue {
  const slots = item.rarity === 2 ? 0 : Math.floor((item.level ?? cap) / 5);
  const rolls = item.substats ?? [];
  if (rolls.length > slots) {
    return "TOO_MANY_SUBSTATS";
  }
  const keys = new Set<string>();
  for (const stat of rolls) {
    if (keys.has(stat.key)) {
      return "DUPLICATE_SUBSTAT";
    }
    keys.add(stat.key);
    if (validate(mainOnly, stat.key)) {
      return "MAIN_ONLY_STAT";
    }
    if (!validRoll(stat)) {
      return "INVALID_STAT_VALUE";
    }
  }
}

export function echoError(item: Infer<typeof echoItem>): Issue {
  if (!uuid.test(item.instanceId)) {
    return "INVALID_INSTANCE_ID";
  }
  if (
    !(
      uint(item.echoId, 0xff_ff_ff_ff) &&
      uint(item.sonataId, 65_535) &&
      uint(item.equippedBy ?? undefined, 0xff_ff_ff_ff)
    )
  ) {
    return "INVALID_FIELD";
  }
  if (item.cost !== undefined && ![1, 3, 4].includes(item.cost)) {
    return "INVALID_COST";
  }
  if (!uint(item.rarity, 5, 2)) {
    return "INVALID_RARITY";
  }
  const cap = (item.rarity ?? 5) * 5;
  if (!uint(item.level, cap)) {
    return "INVALID_LEVEL";
  }
  if (!uint(item.equippedSlot, 5, 1)) {
    return "INVALID_SLOT";
  }
  if (item.equippedSlot !== undefined && typeof item.equippedBy !== "number") {
    return "SLOT_WITHOUT_OWNER";
  }
  if (item.mainStat && !validRoll(item.mainStat)) {
    return "INVALID_STAT_VALUE";
  }
  // Only wuwa-schema computes the fingerprint. Require its inputs and canonical encoding.
  if (
    item.fingerprint !== undefined &&
    (!digest.test(item.fingerprint) ||
      [
        item.cost,
        item.rarity,
        item.sonataId,
        item.level,
        item.mainStat,
        item.substats,
      ].includes(undefined))
  ) {
    return "INVALID_FINGERPRINT";
  }
  return substatError(item, cap);
}

export function weaponError(item: Infer<typeof weaponItem>): Issue {
  if (!uuid.test(item.instanceId)) {
    return "INVALID_INSTANCE_ID";
  }
  if (
    !(
      uint(item.weaponId, 0xff_ff_ff_ff) &&
      uint(item.equippedBy ?? undefined, 0xff_ff_ff_ff) &&
      uint(item.level) &&
      uint(item.ascension)
    )
  ) {
    return "INVALID_FIELD";
  }
  if (!uint(item.rank, 5, 1)) {
    return "INVALID_RANK";
  }
}

export function resonatorError(item: Infer<typeof resonatorState>): Issue {
  if (!uint(item.resonanceChain, 6)) {
    return "INVALID_RESONANCE_CHAIN";
  }
  if (
    !(
      uint(item.resonatorId, 0xff_ff_ff_ff) &&
      uint(item.level) &&
      uint(item.ascension) &&
      Object.values(item.forte ?? {}).every((value) => uint(value))
    )
  ) {
    return "INVALID_FIELD";
  }
  if (
    (item.inherentSkills && item.inherentSkills.length !== 2) ||
    (item.minorNodes && item.minorNodes.length !== 8)
  ) {
    return "INVALID_FIELD";
  }
}

const document = v.object({
  schemaVersion: v.number(),
  patch: v.string(),
  echoes: v.array(echoItem),
  weapons: v.array(weaponItem),
  resonators: v.array(resonatorState),
});

/** Newer input may have other fields, so check its version first. */
export function otherVersion(input: unknown) {
  return (
    typeof input === "object" &&
    input !== null &&
    "schemaVersion" in input &&
    typeof input.schemaVersion === "number" &&
    input.schemaVersion !== 1
  );
}

export function wosError(input: unknown): Issue {
  if (otherVersion(input)) {
    return "UNSUPPORTED_SCHEMA_VERSION";
  }
  if (!validate(document, input)) {
    return validate(document, input, { allowUnknownFields: true })
      ? "UNKNOWN_FIELD"
      : "INVALID_FIELD";
  }
  const result = checkInventory(input);
  return "reason" in result ? result.reason : undefined;
}

type Assignment = Pick<Infer<typeof echoItem>, "instanceId" | "equippedBy">;

export function overfillsOwner(before: Assignment[], after: Assignment[]) {
  const previous = new Map(
    before.map((item) => [item.instanceId, item.equippedBy])
  );
  const counts = new Map<number, number>();
  const gained = new Set<number>();
  for (const { instanceId, equippedBy: owner } of after) {
    if (typeof owner !== "number") {
      continue;
    }
    const count = (counts.get(owner) ?? 0) + 1;
    counts.set(owner, count);
    if (previous.get(instanceId) !== owner) {
      gained.add(owner);
    }
    // Existing overfilled owners may keep or remove their own Echoes.
    if (count > 5 && gained.has(owner)) {
      return true;
    }
  }
  return false;
}

export function echoSlot(item: Infer<typeof echoItem>) {
  return item.equippedSlot === undefined
    ? undefined
    : `${item.equippedBy}:${item.equippedSlot}`;
}

function duplicate<T>(
  seen: Set<T>,
  key: T | null | undefined,
  code: ValidationCode
) {
  if (key === null || key === undefined) {
    return;
  }
  if (seen.has(key)) {
    return code;
  }
  seen.add(key);
}

export function checkInventory(
  input: Pick<Infer<typeof document>, "echoes" | "weapons" | "resonators">
) {
  const ids = new Set<string>();
  const slots = new Set<string>();
  const owners = new Set<number>();
  const resonators = new Set<number>();
  for (const [index, item] of input.echoes.entries()) {
    const reason =
      echoError(item) ??
      duplicate(ids, item.instanceId, "DUPLICATE_INSTANCE_ID") ??
      duplicate(slots, echoSlot(item), "DUPLICATE_ECHO_SLOT");
    if (reason) {
      return { table: "echoes", index, reason };
    }
  }
  for (const [index, item] of input.weapons.entries()) {
    const reason =
      weaponError(item) ??
      duplicate(ids, item.instanceId, "DUPLICATE_INSTANCE_ID") ??
      duplicate(owners, item.equippedBy, "DUPLICATE_WEAPON_OWNER");
    if (reason) {
      return { table: "weapons", index, reason };
    }
  }
  for (const [index, item] of input.resonators.entries()) {
    const reason =
      resonatorError(item) ??
      duplicate(resonators, item.resonatorId, "DUPLICATE_RESONATOR");
    if (reason) {
      return { table: "resonators", index, reason };
    }
  }
  return { ids, slots, owners };
}
