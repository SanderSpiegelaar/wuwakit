import type { EchoItem } from "./generated/EchoItem";
import type { ForteLevels } from "./generated/ForteLevels";
import type { MaterialBalance } from "./generated/MaterialBalance";
import type { ResonatorState } from "./generated/ResonatorState";
import type { WeaponItem } from "./generated/WeaponItem";

const instanceId = "a61bf8a1-9ea1-4f34-96a8-07e6a8b9466f";
const forte = { skill: 6 } satisfies ForteLevels;

export const echo = { instanceId, echoId: 1 } satisfies EchoItem;
export const unequipped = {
  ...echo,
  equippedBy: null,
  substats: [],
} satisfies EchoItem;
export const weapon = {
  instanceId,
  weaponId: 2,
  equippedBy: 3,
} satisfies WeaponItem;
export const resonator = { resonatorId: 3, forte } satisfies ResonatorState;
export const material = { itemId: 4, quantity: 0 } satisfies MaterialBalance;

// @ts-expect-error An unknown level must be omitted.
export const invalid = { ...echo, level: null } satisfies EchoItem;
