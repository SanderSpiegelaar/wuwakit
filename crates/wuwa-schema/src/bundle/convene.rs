use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Convene {
    pub pools: Vec<Pool>,
    pub standard_five_stars: Vec<StandardFiveStar>,
    pub servers: Vec<Server>,
}

#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum PoolItem {
    Resonator,
    Weapon,
}
#[derive(Clone, Debug, PartialEq, Copy, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Guarantee {
    Unknown,
    None,
    AlwaysFeatured,
    FiftyFiftyThenFeatured,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, optional_fields)]
pub struct Pool {
    pub card_pool_type: u8,
    pub name: String,
    pub item_kind: PoolItem,
    pub guarantee: Guarantee,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub four_star_pity_pulls: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub five_star_pity_pulls: Option<u16>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct StandardFiveStar {
    pub kind: PoolItem,
    pub resource_id: u32,
    #[ts(type = "number")]
    pub since_utc_ms: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Server {
    pub server_id: String,
    pub region: String,
    pub utc_offset_minutes: i16,
}
