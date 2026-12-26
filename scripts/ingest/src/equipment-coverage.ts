import type { CombatEffect } from "../../../packages/shared-types/src/generated/CombatEffect";

export function equipmentCoverage(
  catalog: Record<string, Map<number, CombatEffect[]>>
) {
  return Object.entries(catalog).map(([kind, items]) => {
    const entries = [...items.values()];
    const effects = entries.flat();
    const unsupported = effects.filter(
      (e) => e.effect.kind === "unsupported"
    ).length;
    const empty = entries.filter((list) => list.length === 0).length;
    const partial = entries.filter((list) =>
      list.some((e) => e.effect.kind !== "unsupported")
    ).length;
    return `${kind}: ${items.size} items, ${effects.length - unsupported} supported effects, ${unsupported} unsupported effects, ${items.size - partial - empty} unsupported-only items, ${empty} without effects`;
  });
}
