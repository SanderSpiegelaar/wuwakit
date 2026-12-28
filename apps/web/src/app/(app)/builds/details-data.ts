import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ResonatorState } from "../../../../../../packages/shared-types/src/generated/ResonatorState";
import type { WeaponItem } from "../../../../../../packages/shared-types/src/generated/WeaponItem";
import type { WosDocument } from "../../../../../../packages/shared-types/src/generated/WosDocument";
import { statParts } from "../echoes/display";

export interface Equipment {
  echoes: EchoItem[];
  resonator: Omit<ResonatorState, "minorNodes" | "inherentSkills"> & {
    minorNodes?: boolean[];
    inherentSkills?: boolean[];
  };
  weapon?: WeaponItem;
}
export type Edits = Record<string, string>;
export const fortes = {
  normal: "Basic Attack",
  skill: "Resonance Skill",
  circuit: "Forte Circuit",
  liberation: "Resonance Liberation",
  intro: "Intro Skill",
} as const;
export const forteKeys = Object.keys(fortes) as (keyof typeof fortes)[];

export function echoRows(bundle: GameDataBundle, item: EchoItem) {
  return bundle.echoTables.mainStats.filter(
    (row) => row.cost === item.cost && row.rarityStars === item.rarity
  );
}

const flat = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  maximumFractionDigits: 0,
  roundingMode: "trunc",
});

export function mainStats(
  bundle: GameDataBundle,
  item: EchoItem,
  level: number | undefined
) {
  const row = echoRows(bundle, item).find((r) => r.level === level);
  return (
    row?.variable.map((roll) => {
      const [, shown] = statParts(roll);
      return {
        key: roll.key,
        value: Number(
          typeof shown === "string" ? shown.slice(0, -1) : flat.format(shown)
        ),
      };
    }) ?? []
  );
}

export function editField(
  bundle: GameDataBundle,
  echoes: EchoItem[],
  edits: Edits,
  key: string,
  value: string
) {
  const next = { ...edits, [key]: value };
  const item = echoes.find((e) => key === `${e.instanceId}.level`);
  if (item) {
    const stat = `${item.instanceId}.mainStat`;
    if (
      next[stat] &&
      !(
        value &&
        mainStats(bundle, item, Number(value)).some(
          (roll) => roll.key === next[stat]
        )
      )
    ) {
      next[stat] = "";
    }
  }
  return next;
}

function changed(raw: string | undefined, known?: number) {
  if (!raw || Number(raw) === known) {
    return;
  }
  return Number(raw);
}

export function detailsDocument(
  bundle: GameDataBundle,
  { resonator, weapon, echoes }: Equipment,
  edits: Edits
) {
  const document: WosDocument = {
    schemaVersion: bundle.requiredWosSchemaVersion,
    patch: bundle.patch,
    resonators: [],
    weapons: [],
    echoes: [],
  };
  const update: ResonatorState = { resonatorId: resonator.resonatorId };
  const errors: Record<string, string> = {};
  for (const key of ["level", "ascension", "resonanceChain"] as const) {
    const value = changed(edits[key], resonator[key]);
    if (value !== undefined) {
      update[key] = value;
    }
  }
  for (const key of forteKeys) {
    const value = changed(edits[`forte.${key}`], resonator.forte?.[key]);
    if (value !== undefined) {
      update.forte ??= {};
      update.forte[key] = value;
    }
  }
  fillNodes(resonator, edits, update, errors);
  if (Object.keys(update).length > 1) {
    document.resonators.push(update);
  }
  if (weapon) {
    const row: WeaponItem = {
      instanceId: weapon.instanceId,
      weaponId: weapon.weaponId,
    };
    for (const key of ["level", "ascension", "rank"] as const) {
      const value = changed(edits[`weapon.${key}`], weapon[key]);
      if (value !== undefined) {
        row[key] = value;
      }
    }
    if (Object.keys(row).length > 2) {
      document.weapons.push(row);
    }
  }
  fillEchoes(bundle, echoes, edits, document, errors);
  return {
    document,
    errors,
    dirty: !!(
      document.echoes.length ||
      document.weapons.length ||
      document.resonators.length ||
      Object.keys(errors).length
    ),
  };
}

function fillNodes(
  resonator: Equipment["resonator"],
  edits: Edits,
  update: ResonatorState,
  errors: Record<string, string>
) {
  // WOS represents each group as one optional tuple. Never pad a partial answer with false.
  for (const group of ["minorNodes", "inherentSkills"] as const) {
    const known = resonator[group];
    const values = Array.from(
      { length: group === "minorNodes" ? 8 : 2 },
      (_, i) => edits[`${group}.${i}`] || known?.[i]?.toString()
    );
    if (values.every((value, i) => value === known?.[i]?.toString())) {
      continue;
    }
    const missing = values.indexOf(undefined);
    if (missing !== -1) {
      errors[`${group}.${missing}`] =
        "Complete this group or leave the whole group unknown.";
    } else if (group === "minorNodes") {
      update.minorNodes = values.map(
        (v) => v === "true"
      ) as ResonatorState["minorNodes"];
    } else {
      update.inherentSkills = values.map(
        (v) => v === "true"
      ) as ResonatorState["inherentSkills"];
    }
  }
}

function fillEchoes(
  bundle: GameDataBundle,
  echoes: EchoItem[],
  edits: Edits,
  document: WosDocument,
  errors: Record<string, string>
) {
  for (const item of echoes) {
    const id = item.instanceId;
    const level = changed(edits[`${id}.level`], item.level);
    const slot = changed(edits[`${id}.equippedSlot`], item.equippedSlot);
    const key = edits[`${id}.mainStat`];
    const mainStat = mainStats(bundle, item, level ?? item.level).find(
      (s) => s.key === key
    );
    if (key && !mainStat) {
      errors[`${id}.mainStat`] = "Choose a level and a matching main stat.";
    }
    if (level !== undefined || slot !== undefined || mainStat) {
      document.echoes.push({
        instanceId: id,
        echoId: item.echoId,
        level,
        mainStat,
        equippedSlot: slot,
        equippedBy: item.equippedBy,
      });
    }
  }
}
