import type { inferParserType } from "nuqs";
import { createParser, parseAsStringLiteral } from "nuqs";
import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import type { StatKey } from "../../../../../../packages/shared-types/src/generated/StatKey";
import type { Chances } from "./build-chance";
import { probability } from "./build-chance";
import type { catalog } from "./display";
import { unavailable } from "./next-tune";

export const stats = {
  hp_flat: "HP",
  hp_pct: "HP %",
  atk_flat: "ATK",
  atk_pct: "ATK %",
  def_flat: "DEF",
  def_pct: "DEF %",
  crit_rate: "CRIT RATE",
  crit_dmg: "CRIT DMG",
  energy_regen: "ENERGY REGEN",
  basic_dmg: "BASIC DMG",
  heavy_dmg: "HEAVY DMG",
  skill_dmg: "SKILL DMG",
  liberation_dmg: "LIBERATION DMG",
  healing_bonus: "HEALING BONUS",
  glacio_dmg: "GLACIO DMG",
  fusion_dmg: "FUSION DMG",
  electro_dmg: "ELECTRO DMG",
  aero_dmg: "AERO DMG",
  spectro_dmg: "SPECTRO DMG",
  havoc_dmg: "HAVOC DMG",
} satisfies Record<StatKey, string>;

const decimal = /^(?:0|[1-9]\d*)$/u;
function numberFilter(max: number, none = false) {
  return createParser({
    parse(value) {
      return (none && value === "none") ||
        (decimal.test(value) && Number(value) <= max)
        ? value
        : null;
    },
    serialize: String,
  });
}
const statKey = parseAsStringLiteral(Object.keys(stats));
const searchText = /^[\p{L}\p{M}\p{N} #.:'’%_-]{0,80}$/u;
const uuid = /[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}/iu;
export function validSearch(text: string) {
  return searchText.test(text) && !uuid.test(text);
}
export const filters = {
  q: createParser({
    parse: (value) => (validSearch(value) ? value : null),
    serialize: String,
  }).withDefault(""),
  sonata: numberFilter(65_535),
  main: statKey,
  sub: statKey,
  level: numberFilter(25),
  owner: numberFilter(4_294_967_295, true),
  unknown: parseAsStringLiteral(["yes"]),
  tuning: parseAsStringLiteral(["positive", "zero"]),
  sort: parseAsStringLiteral(["highest", "lowest", "name", "tuning"]),
};
export type Filters = inferParserType<typeof filters>;
function incomplete(item: EchoItem) {
  return (
    item.sonataId === undefined ||
    item.cost === undefined ||
    item.rarity === undefined ||
    item.level === undefined ||
    item.mainStat === undefined ||
    item.substats === undefined ||
    item.equippedBy === undefined ||
    (item.equippedBy !== null && item.equippedSlot === undefined) ||
    item.locked === undefined ||
    item.discarded === undefined
  );
}
function tuningMatch(id: string, filter: Filters["tuning"], chances: Chances) {
  // A failed calculation says nothing about the chance, so its row stays.
  if (!(filter && chances.has(id)) || chances.get(id) === unavailable) {
    return true;
  }
  const chance = probability(chances.get(id));
  return (
    chance !== undefined && (filter === "positive" ? chance > 0 : chance === 0)
  );
}

function byChance(chances: Chances) {
  return (a: EchoItem, b: EchoItem) => {
    const left = probability(chances.get(a.instanceId)),
      right = probability(chances.get(b.instanceId));
    if (left === undefined || right === undefined) {
      return Number(left === undefined) - Number(right === undefined);
    }
    return right - left;
  };
}
export function selectEchoes(
  data: EchoItem[],
  f: Filters,
  echoes: ReturnType<typeof catalog>,
  chances: Chances = new Map()
) {
  const name = (item: EchoItem) => echoes.get(item.echoId)?.names.en ?? "";
  const query = f.q.trim().toLowerCase();
  const matches = data.filter(
    (item) =>
      tuningMatch(item.instanceId, f.tuning, chances) &&
      (!f.sonata || item.sonataId === Number(f.sonata)) &&
      (!f.level || item.level === Number(f.level)) &&
      (!f.main || item.mainStat?.key === f.main) &&
      (!f.sub || item.substats?.some((roll) => roll.key === f.sub)) &&
      (!f.owner ||
        item.equippedBy === (f.owner === "none" ? null : Number(f.owner))) &&
      (!f.unknown || incomplete(item)) &&
      (!query ||
        name(item).toLowerCase().includes(query) ||
        `#${item.echoId}`.includes(query))
  );
  if (f.sort === "tuning") {
    matches.sort(byChance(chances));
  } else if (f.sort === "name") {
    matches.sort(
      (a, b) => name(a).localeCompare(name(b)) || a.echoId - b.echoId
    );
  } else if (f.sort) {
    const direction = f.sort === "highest" ? -1 : 1;
    matches.sort((a, b) => {
      if (a.level === undefined || b.level === undefined) {
        return Number(a.level === undefined) - Number(b.level === undefined);
      }
      return direction * (a.level - b.level);
    });
  }
  return matches;
}
