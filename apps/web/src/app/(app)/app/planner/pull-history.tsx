import { useQuery } from "convex/react";
import type { ReactNode } from "react";
import { useAllPages } from "@/account/pages";
import { api } from "../../../../../../../convex/_generated/api";
import type { ConfirmedBanner } from "../../../../../../../packages/shared-types/src/generated/ConfirmedBanner";
import type { ConvenePull } from "../../../../../../../packages/shared-types/src/generated/ConvenePull";
import type { Pool } from "../../../../../../../packages/shared-types/src/generated/Pool";
import { BannerPages } from "../convene/banner-pages";

type Render = (history?: string) => ReactNode;

function PoolHistory({
  ids,
  pulls,
  banners,
  children,
}: {
  ids: [number, ...number[]];
  pulls: ConvenePull[];
  banners: ConfirmedBanner[];
  children: (pulls: ConvenePull[], banners: ConfirmedBanner[]) => ReactNode;
}) {
  const [id, ...rest] = ids;
  const { results, status } = useAllPages(api.account.listPulls, {
    cardPoolType: id,
  });
  if (status !== "Exhausted") {
    return <p role="status">Loading pull history…</p>;
  }
  return (
    <BannerPages
      cardPoolType={id}
      loading={<p role="status">Loading banners…</p>}
    >
      {(rows) =>
        rest[0] === undefined ? (
          children(pulls.concat(results), banners.concat(rows))
        ) : (
          <PoolHistory
            banners={banners.concat(rows)}
            ids={[rest[0], ...rest.slice(1)]}
            pulls={pulls.concat(results)}
          >
            {children}
          </PoolHistory>
        )
      }
    </BannerPages>
  );
}

export function PullHistory({
  pools,
  children,
}: {
  pools: Pool[];
  children: Render;
}) {
  const coverage = useQuery(api.account.listCoverage);
  if (!coverage) {
    return <p role="status">Checking history…</p>;
  }
  const known = coverage.filter((c) =>
    pools.some((pool) => pool.cardPoolType === c.cardPoolType)
  );
  const [first, ...rest] = known;
  if (!first) {
    return children();
  }
  return (
    <PoolHistory
      banners={[]}
      ids={[first.cardPoolType, ...rest.map((c) => c.cardPoolType)]}
      pulls={[]}
    >
      {(pulls, banners) =>
        children(
          JSON.stringify({ action: "pulls", coverage: known, pulls, banners })
        )
      }
    </PoolHistory>
  );
}
