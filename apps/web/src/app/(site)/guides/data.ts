import bundle from "../../../../public/site/tuning-4.0.json";
export const names: Record<string, string> = {
  crit_rate: "Crit. Rate",
  crit_dmg: "Crit. DMG",
  hp_flat: "HP",
  hp_pct: "HP%",
  atk_pct: "ATK%",
  def_pct: "DEF%",
  energy_regen: "Energy Regen",
  skill_dmg: "Resonance Skill DMG Bonus",
  basic_dmg: "Basic Attack DMG Bonus",
  heavy_dmg: "Heavy Attack DMG Bonus",
  liberation_dmg: "Resonance Liberation DMG Bonus",
  atk_flat: "ATK",
  def_flat: "DEF",
};
export function tiers(key: string) {
  const row = bundle.echoTables.substats.find((x) => x.key === key);
  if (!row) {
    throw new Error(`Missing tiers for ${key}`);
  }
  return row.values.map((n, i) => {
    const weight = row.odds.weights[i];
    if (weight === undefined) {
      throw new Error("Missing roll weight");
    }
    return {
      label: key.endsWith("_flat") ? String(n) : `${n}%`,
      weight,
    };
  });
}
export const chance = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 2,
});
export const premium: [string, string, string, string, string][] = [
  ["+0 to +5", "Slot 1", "4,400", "10", "2,440"],
  ["+5 to +10", "Slot 2", "12,100", "10", "3,210"],
  ["+10 to +15", "Slot 3", "23,100", "10", "4,310"],
  ["+15 to +20", "Slot 4", "39,500", "10", "5,950"],
  ["+20 to +25", "Slot 5", "63,500", "10", "8,350"],
  ["Total", "5 slots", "142,600", "50", "24,260"],
];
export const savePremium: [string, string, string, string, string][] = [
  ["+5", "4,400", "138,200", "40", "21,820"],
  ["+10", "16,500", "126,100", "30", "18,610"],
  ["+15", "39,600", "103,000", "20", "14,300"],
  ["+20", "79,100", "63,500", "10", "8,350"],
];
export const advanced: [string, string, string, string, string][] = [
  ["+0 to +5", "Slot 1", "3,520", "10", "1,352"],
  ["+5 to +10", "Slot 2", "9,680", "10", "1,968"],
  ["+10 to +15", "Slot 3", "18,480", "10", "2,848"],
  ["+15 to +20", "Slot 4", "31,600", "10", "4,160"],
  ["Total", "4 slots", "63,280", "40", "10,328"],
];
export const saveAdvanced: [string, string, string, string, string][] = [
  ["+5", "3,520", "59,760", "30", "8,976"],
  ["+10", "13,200", "50,080", "20", "7,008"],
  ["+15", "31,680", "31,600", "10", "4,160"],
];
export const medium: [string, string, string, string, string][] = [
  ["+0 to +5", "Slot 1", "1,760", "10", "676"],
  ["+5 to +10", "Slot 2", "4,840", "10", "984"],
  ["+10 to +15", "Slot 3", "9,240", "10", "1,424"],
  ["Total", "3 slots", "15,840", "30", "3,084"],
];
