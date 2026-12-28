import { randomUUID } from "node:crypto";
import account from "../../../../crates/wuwa-wasm/tests/parity/account.json" with {
  type: "json",
};

const keys = [
  "crit_rate",
  "crit_dmg",
  "energy_regen",
  "atk_pct",
  "atk_flat",
  "heavy_dmg",
  "liberation_dmg",
];
const trios = keys.flatMap((a, i) =>
  keys
    .slice(i + 1)
    .flatMap((b, j) => keys.slice(i + j + 2).map((c) => [a, b, c]))
);

/** The search skips interchangeable Echoes. No trio here is better than another. */
export function distinctEchoes(length: number) {
  const [echo] = account.echoes;
  if (!echo) {
    throw new Error("Missing Echo fixture");
  }
  return Array.from({ length }, (_, i) => ({
    ...echo,
    instanceId: randomUUID(),
    substats: (trios[i % trios.length] ?? []).map((key) => ({ key, value: 7 })),
  }));
}
