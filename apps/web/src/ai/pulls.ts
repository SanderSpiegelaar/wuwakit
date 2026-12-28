import type { AccountDiagnostic } from "../../../../packages/shared-types/src/generated/AccountDiagnostic";
import type { ConfirmedBanner } from "../../../../packages/shared-types/src/generated/ConfirmedBanner";
import type { Convene } from "../../../../packages/shared-types/src/generated/Convene";
import type { ConvenePull } from "../../../../packages/shared-types/src/generated/ConvenePull";
import type { ConveneState } from "../../../../packages/shared-types/src/generated/ConveneState";
export function currentBanner(row: ConfirmedBanner, now: number) {
  return (
    row.startsBasis === "utc" &&
    row.endsBasis === "utc" &&
    row.startsAt <= now &&
    now < row.endsAt
  );
}

// Resolve server-clock intervals only when history identifies a single known region.
export function schedule(history: string, convene: Convene) {
  const {
    pulls,
    banners,
  }: { pulls: ConvenePull[]; banners: ConfirmedBanner[] } = JSON.parse(history);
  const regions = new Set(pulls.map((p) => p.serverRegion));
  const server =
    regions.size === 1
      ? convene.servers.find((s) => regions.has(s.region))
      : undefined;
  const offset = server ? server.utcOffsetMinutes * 60_000 : Number.NaN;
  return banners
    .filter((row) =>
      convene.pools.some(
        (p) => p.cardPoolType === row.cardPoolType && p.itemKind === "resonator"
      )
    )
    .map((row) => ({
      cardPoolType: row.cardPoolType,
      featuredIds: row.featuredIds,
      startsAt: row.startsAt - (row.startsBasis === "utc" ? 0 : offset),
      startsBasis: "utc" as const,
      endsAt: row.endsAt - (row.endsBasis === "utc" ? 0 : offset),
      endsBasis: "utc" as const,
    }))
    .filter(
      (row) => Number.isFinite(row.startsAt) && Number.isFinite(row.endsAt)
    );
}

const collabPools = new Set([10, 11]);
// A later collab may start again at 0, so older pulls prove nothing about the current one.
export function provenStates(
  states: ConveneState[],
  history: string,
  active: ConfirmedBanner[]
) {
  const { pulls }: { pulls: ConvenePull[] } = JSON.parse(history);
  return states.map((state) => {
    const { cardPoolType } = state;
    const latest = Math.max(
      ...pulls
        .filter((p) => p.cardPoolType === cardPoolType)
        .map((p) => p.pulledAt)
    );
    const proven =
      !collabPools.has(cardPoolType) ||
      active.some(
        (row) =>
          row.cardPoolType === cardPoolType &&
          row.startsAt <= latest &&
          latest < row.endsAt
      );
    return proven
      ? state
      : { cardPoolType, pity: 0, pityExact: false, guaranteed: null };
  });
}

export function pityText(state: ConveneState) {
  const guarantee = state.guaranteed ? "Yes" : "No";
  return `${state.pityExact ? "" : "At least "}${state.pity} pulls toward pity · Featured guarantee: ${state.guaranteed === null ? "Unknown" : guarantee}`;
}

export function incomplete(data: AccountDiagnostic, pool: ConveneState) {
  return (
    !pool.pityExact || data.coverage.poolsWithGaps.includes(pool.cardPoolType)
  );
}
