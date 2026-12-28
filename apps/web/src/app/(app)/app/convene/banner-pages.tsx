import { useQuery } from "convex/react";
import type { ReactNode } from "react";
import { api } from "../../../../../../../convex/_generated/api";
import type { ConfirmedBanner } from "../../../../../../../packages/shared-types/src/generated/ConfirmedBanner";

export function BannerPages({
  cardPoolType,
  children,
  loading,
  banners = [],
  cursor = null,
}: {
  cardPoolType: number;
  children: (rows: ConfirmedBanner[]) => ReactNode;
  loading: ReactNode;
  banners?: ConfirmedBanner[];
  cursor?: string | null;
}) {
  // Only the intervals matter. A constant time lets players share the cached result.
  const result = useQuery(api.gameData.bannersByPool, {
    cardPoolType,
    cursor,
    now: { utc: 0, server: 0 },
  });
  if (!result) {
    return loading;
  }
  const rows = banners.concat(
    result.page.map(({ banner: { patchVersion, sourceUrl, ...row } }) => row)
  );
  if (result.isDone) {
    return children(rows);
  }
  return (
    <BannerPages
      banners={rows}
      cardPoolType={cardPoolType}
      cursor={result.continueCursor}
      loading={loading}
    >
      {children}
    </BannerPages>
  );
}
