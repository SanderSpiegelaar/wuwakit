use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ActivityYield {
    pub activity_id: u32,
    pub waveplates_per_run: u16,
    /// Highest sourced SOL3 Phase.
    pub sol3_phase: u8,
    // Sample patch or inclusive range, e.g. 2.1-2.5.
    pub patch: String,
    pub sample_size: u32,
    pub drops: Vec<MaterialYield>,
}

impl ActivityYield {
    pub(super) fn valid_sample(&self) -> bool {
        fn version(s: &str) -> Option<(u32, u32)> {
            let (major, minor) = s.split_once('.')?;
            let major = major.parse().ok()?;
            (major > 0).then_some((major, minor.parse().ok()?))
        }

        let (first, last) = self
            .patch
            .split_once('-')
            .unwrap_or((&self.patch, &self.patch));
        self.sample_size >= 400
            && (1..=8).contains(&self.sol3_phase)
            && matches!((version(first), version(last)), (Some(a), Some(b)) if a <= b)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct MaterialYield {
    pub item_id: u32,
    pub expected_quantity_per_run: f64,
    /// Key in scripts/ingest/sources.json. DATA-12 checks membership, Rust checks nonempty.
    pub source: String,
}
