export const costKey = "wuwakit_echo_cost_limit";
export const costs = Array.from({ length: 13 }, (_, i) => String(i));
export function savedCost() {
  try {
    const value = localStorage.getItem(costKey);
    if (value && costs.includes(value)) {
      return value;
    }
  } catch {
    // The limit still works for this visit when storage is disabled.
  }
  return "12";
}
