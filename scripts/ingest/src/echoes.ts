import { Effect } from "effect";
import type { Echo } from "../../../packages/shared-types/src/generated/Echo";
import type { Element } from "../../../packages/shared-types/src/generated/Element";
import type { Entity } from "../../../packages/shared-types/src/generated/Entity";
import type { Hit } from "../../../packages/shared-types/src/generated/Hit";
import type { Sonata } from "../../../packages/shared-types/src/generated/Sonata";
import type { EchoRows, Item } from "./echo-tables";
import { check, EchoError, echoTables, required } from "./echo-tables";

type Damage = EchoRows["damage/damage"][number];
const elements = new Map<number, Element>([
  [1, "glacio"],
  [2, "fusion"],
  [3, "electro"],
  [4, "aero"],
  [5, "spectro"],
  [6, "havoc"],
]);
const scaling = new Map<number, Hit["scalingStat"]>([
  [2, "hp"],
  [7, "atk"],
  [10, "def"],
]);
// Mech Abomination's description explicitly counts its two Mech Waste records as Outro damage.
const categories = new Map<number, "skill" | "echo" | "outro">([
  [4, "skill"],
  [5, "echo"],
  [7, "outro"],
] as const);

function atStar(values: readonly number[], stars: number, id: number) {
  check(
    values.length === 1 || values.length === 5,
    `Unexpected scaling length for damage ${id}`
  );
  return required(
    values[values.length === 1 ? 0 : stars - 1],
    `damage ${id} quality ${stars}`
  );
}

function hit(row: Damage, stars: number): Hit {
  const { Id: id, CalculateType, FormulaType, RelatedProperty } = row;
  const scalingStat = required(
    scaling.get(RelatedProperty),
    `RelatedProperty ${RelatedProperty} on ${id}`
  );
  check(
    CalculateType === 0 || CalculateType === 1,
    `Unknown CalculateType ${CalculateType} on ${id}`
  );
  const healing = CalculateType === 1;
  const custom = FormulaType === 1;
  check(
    FormulaType === 0 ||
      (custom && !healing && row.FormulaParam8[0] === RelatedProperty),
    `Unknown formula on ${id}`
  );
  const multiplierPct =
    atStar(custom ? row.FormulaParam7 : row.RateLv, stars, id) / 100;
  let flatPoints = 0;
  if (healing) {
    flatPoints = atStar(row.CureBaseValue, stars, id);
  }
  if (custom) {
    flatPoints = atStar(row.FormulaParam10, stars, id);
  }
  return {
    id,
    scalingStat,
    levels: [{ multiplierPct, flatPoints }],
    kind: healing
      ? { kind: "healing" }
      : {
          kind: "damage",
          element: required(
            elements.get(row.Element),
            `Element ${row.Element} on ${id}`
          ),
          category: required(
            categories.get(row.Type),
            `Type ${row.Type} on ${id}`
          ),
        },
  };
}

function sonata(
  row: EchoRows["phantom/phantomfettergroup"][number],
  name: string
): Sonata {
  const pieceThresholds = row.FetterMap.map(({ Key }) => {
    check(
      Key === 1 || Key === 2 || Key === 3 || Key === 5,
      `Unknown threshold ${Key} on Sonata ${row.Id}`
    );
    return Key;
  });
  check(
    pieceThresholds.length > 0 &&
      new Set(pieceThresholds).size === pieceThresholds.length,
    `Invalid FetterMap on ${row.Id}`
  );
  return {
    id: row.Id,
    entity: entity(`sonata-${row.Id}`, name),
    pieceThresholds,
  };
}

function entity(slug: string, en: string): Entity {
  return { slug, names: { en }, assetKeys: [], effects: [] };
}

function normalize(rows: EchoRows, texts: ReadonlyMap<string, string>) {
  function name(key: string) {
    const en = required(texts.get(key), `text ${key}`);
    check(en.trim().length > 0, `Empty text ${key}`);
    return en;
  }
  const sonatas = rows["phantom/phantomfettergroup"].map((row) =>
    sonata(row, name(row.FetterGroupName))
  );
  const allowed = new Set(sonatas.map((s) => s.id));
  check(allowed.size === sonatas.length, "Duplicate Sonata");
  function costOf(item: Item) {
    const cost = required(
      rows["phantom/phantomrarity"].find((r) => r.Rare === item.Rarity),
      `Rarity ${item.Rarity}`
    ).Cost;
    check(
      (cost === 1 || cost === 3 || cost === 4) &&
        [1, 3, 4, 4][item.Rarity] === cost,
      `Invalid cost for Rarity ${item.Rarity}`
    );
    return cost;
  }
  const base: Item[] = [];
  const variants: Item[] = [];
  for (const item of rows["phantom/phantomitem"]) {
    // Type 2 is a separate mode catalog. 60200301 is Jinhsi with Basic Attacks,
    // 60200001 is Hoartoise with Cassowary's skill, and 60300001 duplicates Kronablight.
    if (item.PhantomType === 2) {
      continue;
    }
    check(item.PhantomType === 1, `Unknown PhantomType on ${item.ItemId}`);
    if (item.ParentMonsterId === 0) {
      base.push(item);
    } else {
      variants.push(item);
    }
  }
  const tables = echoTables(rows, base, costOf);
  const skills = new Map(
    rows["phantom/phantomskill"].map((s) => [s.PhantomSkillId, s.SettleIds])
  );
  const damage = new Map(rows["damage/damage"].map((d) => [d.Id, d]));
  const unsupported = new Map<number, string>();
  function skillHits(SkillId: number, stars: number) {
    const ids = required(skills.get(SkillId), `PhantomSkillId ${SkillId}`);
    check(
      new Set(ids).size === ids.length,
      `Duplicate hits for skill ${SkillId}`
    );
    const hits: Hit[] = [];
    for (const settle of ids) {
      const row = required(
        damage.get(settle),
        `damage ${settle} for skill ${SkillId}`
      );
      if (row.CalculateType === 0 && row.Element === 0) {
        unsupported.set(settle, "Physical damage has no bundle Element");
      } else if (
        (settle === 20_002_302 &&
          row.FormulaType === 7 &&
          row.CalculateType === 2) ||
        (settle === 20_002_303 &&
          row.FormulaType === 3 &&
          row.CalculateType === 1)
      ) {
        unsupported.set(
          settle,
          "Chasm Guardian HP loss and periodic recovery use custom formulas"
        );
      } else {
        hits.push(hit(row, stars));
      }
    }
    return hits;
  }
  const echoes = new Map<number, Echo>();
  for (const item of base) {
    const { MonsterId: id, QualityId: stars, FetterGroup, SkillId } = item;
    const cost = costOf(item);
    const en = name(item.MonsterName);
    const echo: Echo = echoes.get(id) ?? {
      id,
      cost,
      entity: entity(`echo-${id}`, en),
      sonataIds: [...FetterGroup],
      hitsByRarity: {},
      phantoms: [],
    };
    check(
      !echo.hitsByRarity[stars] &&
        echo.cost === cost &&
        echo.entity.names.en === en &&
        echo.sonataIds.join() === FetterGroup.join() &&
        new Set(FetterGroup).size === FetterGroup.length &&
        FetterGroup.every((s) => allowed.has(s)),
      `Invalid Echo item ${item.ItemId}`
    );
    echo.hitsByRarity[stars] = skillHits(SkillId, stars);
    echoes.set(id, echo);
  }
  for (const item of variants) {
    const parent = required(
      echoes.get(item.ParentMonsterId),
      `base ${item.ParentMonsterId} for Phantom ${item.ItemId}`
    );
    parent.phantoms.push({
      names: { en: name(item.MonsterName) },
      assetKeys: [],
    });
  }
  return {
    echoes: [...echoes.values()],
    sonatas,
    echoTables: tables,
    unsupported,
  };
}

export const normalizeEchoes = (
  rows: EchoRows,
  texts: ReadonlyMap<string, string>
) =>
  Effect.try({
    try: () => normalize(rows, texts),
    catch: (error) => {
      if (error instanceof EchoError) {
        return error;
      }
      throw error;
    },
  });
