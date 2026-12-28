import { Schema as S } from "effect";
import type { CycleStage } from "../../../packages/shared-types/src/generated/CycleStage";
import type { EndgameStage } from "../../../packages/shared-types/src/generated/EndgameStage";

const positive = S.Int.check(S.isGreaterThan(0));
const level = positive.check(S.isLessThanOrEqualTo(65_535));
const buff = S.Struct({ desc: S.String });
const props = S.NonEmptyArray(S.Struct({ key: S.String, value: S.Finite }));
const resist = {
  DamageResistanceElement1: S.Finite,
  DamageResistanceElement2: S.Finite,
  DamageResistanceElement3: S.Finite,
  DamageResistanceElement4: S.Finite,
  DamageResistanceElement5: S.Finite,
  DamageResistanceElement6: S.Finite,
};
const stats = S.Struct({ ...resist, LifeMax: positive, Def: positive });
export function resistances(p: typeof stats.Type, scale: number) {
  return {
    glacio: p.DamageResistanceElement1 / scale,
    fusion: p.DamageResistanceElement2 / scale,
    electro: p.DamageResistanceElement3 / scale,
    aero: p.DamageResistanceElement4 / scale,
    spectro: p.DamageResistanceElement5 / scale,
    havoc: p.DamageResistanceElement6 / scale,
  };
}
const scaled = S.decodeUnknownSync(S.Struct({ ...stats.fields, Lv: level }));
function enemy(path: string, values: typeof props.Type) {
  try {
    const p = scaled(Object.fromEntries(values.map((v) => [v.key, v.value])));
    // Invert wuwa-formulas enemy_defense only when the integer base reproduces DEF.
    const base = Math.ceil((p.Def * 100) / (99 + p.Lv));
    return {
      hp: p.LifeMax,
      stage: {
        enemyLevel: p.Lv,
        resistances: resistances(p, 1),
        ...(Math.floor((base * (99 + p.Lv)) / 100) === p.Def
          ? { enemyBaseDef: base }
          : {}),
      },
    };
  } catch (error) {
    throw new Error(`${path}.whiteGreenProps: ${error}`, { cause: error });
  }
}
function cycle() {
  return {
    stages: {} as Record<string, CycleStage>,
    buffs: new Set<string>(),
    observations: [] as string[],
  };
}
function addBuffs(
  output: ReturnType<typeof cycle>,
  key: string,
  texts: string[]
) {
  for (const text of texts) {
    const plain = text
      .replace(/<[^>]*>/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
    if (plain) {
      output.buffs.add(`${key}: ${plain}`);
    }
  }
}
const floor = S.Struct({
  season: positive,
  areaName: S.NonEmptyString,
  floor: positive,
  buffs: S.Array(buff),
  monsters: S.NonEmptyArray(
    S.Struct({ id: positive, name: S.NonEmptyString, whiteGreenProps: props })
  ),
});
const tower = S.Record(
  S.String,
  S.Record(
    S.String,
    S.Record(S.String, S.Record(S.String, S.NonEmptyArray(floor)))
  )
);
export function toa(raw: unknown, id: number) {
  const result = cycle();
  const areas = S.decodeUnknownSync(tower)(raw)[id];
  if (!areas) {
    throw new Error(`Missing toa[${id}]`);
  }
  for (const row of Object.values(areas).flatMap((area) =>
    Object.values(area).flatMap((f) => Object.values(f).flat())
  )) {
    const key = `${row.areaName} ${row.floor}`;
    if (row.season !== id || result.stages[key]) {
      throw new Error(`Unexpected floor ${key}`);
    }
    const enemies = row.monsters
      .map((m) => ({
        name: `${m.name} (${m.id})`,
        ...enemy(`${key}.monsters[${m.id}]`, m.whiteGreenProps),
      }))
      .sort((a, b) => b.hp - a.hp);
    const [primary, ...others] = enemies;
    if (!primary) {
      throw new Error(key);
    }
    result.stages[key] = {
      ...primary.stage,
      otherEnemies: Object.fromEntries(others.map((m) => [m.name, m.stage])),
    };
    result.observations.push(`${key} ${primary.name} HP ${primary.hp}`);
    addBuffs(
      result,
      key,
      row.buffs.map((b) => b.desc)
    );
  }
  return result;
}
const matrix = S.Struct({
  Season: positive,
  Levels: S.NonEmptyArray(
    S.Struct({
      Name: S.NonEmptyString,
      NewTowerBuffs: S.Array(S.Struct({ Desc: S.String })),
      Waves: S.NonEmptyArray(
        S.Struct({
          Id: positive,
          Name: S.NonEmptyString,
          MonsterLevel: level,
          whiteGreenProps: props,
          ShowBuffIds: S.Array(S.Struct({ SkillDesc: S.String })),
        })
      ),
    })
  ),
});
export function dpmatrix(raw: unknown, id: number) {
  const page = S.decodeUnknownSync(matrix)(raw);
  if (page.Season !== id) {
    throw new Error("Unexpected matrix Season");
  }
  const result = cycle();
  for (const group of page.Levels) {
    addBuffs(
      result,
      group.Name,
      group.NewTowerBuffs.map((b) => b.Desc)
    );
    for (const wave of group.Waves) {
      const key = `${group.Name} ${wave.Id} ${wave.Name}`;
      const { hp, stage } = enemy(key, wave.whiteGreenProps);
      if (stage.enemyLevel !== wave.MonsterLevel || result.stages[key]) {
        throw new Error(`Invalid wave ${key}.MonsterLevel`);
      }
      result.stages[key] = stage;
      result.observations.push(
        `${key} HP ${hp}${stage.enemyBaseDef === undefined ? ", base DEF unknown" : ""}`
      );
      addBuffs(
        result,
        key,
        wave.ShowBuffIds.map((b) => b.SkillDesc)
      );
    }
  }
  return result;
}
const wastes = S.Struct({
  season: positive,
  levels: S.NonEmptyArray(
    S.Struct({
      desc: S.String,
      stages: S.NonEmptyArray(
        S.Struct({
          instId: positive,
          dungeonDesc: S.String,
          buffs: S.Array(buff),
          monsters: S.NonEmptyArray(
            S.Struct({ id: positive, name: S.NonEmptyString })
          ),
        })
      ),
    })
  ),
});
const dungeons = S.Array(
  S.Struct({ Id: S.Int, EntityLevel: S.optionalKey(S.Int) })
);
const monster = S.Struct({
  Id: positive,
  Properties: S.Record(S.String, S.Struct({ Value: S.Finite })),
});
export type ReadPage = (path: string) => Promise<unknown>;
export async function whiwa(
  raw: unknown,
  id: number,
  levels: Map<number, number | undefined>,
  read: ReadPage
) {
  const page = S.decodeUnknownSync(wastes)(raw);
  if (page.season !== id) {
    throw new Error("Unexpected whiwa season");
  }
  const result = cycle();
  for (const group of page.levels) {
    for (const s of group.stages) {
      const key = String(s.instId);
      if (result.stages[key]) {
        throw new Error(`Duplicate stage ${key}`);
      }
      const lv = levels.get(s.instId);
      const known = lv ? { enemyLevel: S.decodeUnknownSync(level)(lv) } : {};
      const otherEnemies: Record<string, EndgameStage> = {};
      for (const m of s.monsters) {
        const data = S.decodeUnknownSync(monster)(
          // biome-ignore lint/performance/noAwaitInLoops: Encore requests must be sequential.
          await read(`monster/${m.id}`)
        );
        if (data.Id !== m.id) {
          throw new Error(`Unexpected monster/${m.id}.Id`);
        }
        const p = S.decodeUnknownSync(stats)(
          Object.fromEntries(
            Object.entries(data.Properties).map(([k, v]) => [k, v.Value])
          )
        );
        otherEnemies[`${m.name} (${m.id})`] = {
          ...known,
          enemyBaseDef: p.Def,
          resistances: resistances(p, 100),
        };
      }
      // Base HP cannot identify the highest-HP enemy after dungeon scaling.
      result.stages[key] = { ...known, otherEnemies };
      result.observations.push(
        `${key} level ${lv || "unknown"}, stage HP and primary RES unknown, display enemies have base RES only`
      );
      addBuffs(result, key, [
        group.desc,
        s.dungeonDesc,
        ...s.buffs.map((b) => b.desc),
      ]);
    }
  }
  return result;
}
export function dungeonLevels(raw: unknown) {
  return new Map(
    S.decodeUnknownSync(dungeons)(raw).map((r) => [r.Id, r.EntityLevel])
  );
}
