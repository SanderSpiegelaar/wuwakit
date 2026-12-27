import { Schema } from "effect";
import type { Convene } from "../../../packages/shared-types/src/generated/Convene";
import content from "../content/convene.json";

const kind = Schema.Literals(["resonator", "weapon"]);
const pulls = Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0)));
const { pools, servers, standardFiveStars } = Schema.decodeUnknownSync(
  Schema.Struct({
    pools: Schema.Array(
      Schema.Struct({
        cardPoolType: Schema.Int,
        name: Schema.String,
        itemKind: kind,
        guarantee: Schema.Literals([
          "unknown",
          "none",
          "always_featured",
          "fifty_fifty_then_featured",
        ]),
        fourStarPityPulls: pulls,
        fiveStarPityPulls: pulls,
      })
    ),
    standardFiveStars: Schema.Array(
      Schema.Struct({ kind, resourceId: Schema.Int, since: Schema.String })
    ),
    servers: Schema.Array(
      Schema.Struct({
        serverId: Schema.String,
        region: Schema.String,
        utcOffsetMinutes: Schema.Int,
      })
    ),
  })
)(content);

export const convene: Convene = {
  pools: [...pools],
  servers: [...servers],
  standardFiveStars: standardFiveStars.map(({ since, ...row }) => ({
    ...row,
    sinceUtcMs: Date.parse(since),
  })),
};
