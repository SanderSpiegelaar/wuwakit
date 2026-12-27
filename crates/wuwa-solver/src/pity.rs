//! Five-star pity for one pool of normalized Convene history.
use serde::Deserialize;
use time::{PlainDateTime, macros::format_description};
use wuwakit_schema::{
    ConveneCoverage, ConvenePull, ConveneState, ImportOutcome,
    bundle::convene::{Convene, Guarantee, Pool},
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Banner {
    pub card_pool_type: u8,
    pub featured_ids: Vec<u32>,
    pub starts_at: i64,
    pub starts_basis: Basis,
    pub ends_at: i64,
    pub ends_basis: Basis,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Basis {
    Server,
    Utc,
}

fn covering<'a>(pull: &ConvenePull, banners: &'a [Banner]) -> Option<&'a Banner> {
    let clock = |basis| match basis {
        Basis::Utc => Some(pull.pulled_at),
        Basis::Server => PlainDateTime::parse(
            &pull.raw_server_time,
            format_description!("[year]-[month]-[day] [hour]:[minute]:[second]"),
        )
        .ok()
        .map(|t| t.assume_utc().unix_timestamp() * 1000),
    };
    let mut rows = banners.iter().filter(|b| {
        b.card_pool_type == pull.card_pool_type
            && clock(b.starts_basis).is_some_and(|t| t >= b.starts_at)
            && clock(b.ends_basis).is_some_and(|t| t < b.ends_at)
    });
    let row = rows.next()?;
    // Overlapping corrections do not identify a unique banner.
    rows.next().is_none().then_some(row)
}

fn guarantee(data: &Convene, pool: &Pool, pull: &ConvenePull, banner: &Banner) -> Option<bool> {
    match pool.guarantee {
        Guarantee::Unknown | Guarantee::None => None,
        Guarantee::AlwaysFeatured => Some(true),
        Guarantee::FiftyFiftyThenFeatured => {
            if banner.featured_ids.contains(&pull.resource_id) {
                return Some(false);
            }
            data.standard_five_stars
                .iter()
                .any(|item| {
                    item.kind == pool.item_kind
                        && item.resource_id == pull.resource_id
                        && item.since_utc_ms <= pull.pulled_at
                })
                .then_some(true)
        }
    }
}

pub fn pity(
    data: &Convene,
    coverage: &ConveneCoverage,
    pulls: &[ConvenePull],
    banners: &[Banner],
) -> ConveneState {
    let card_pool_type = coverage.card_pool_type;
    let unknown = ConveneState {
        card_pool_type,
        pity: 0,
        pity_exact: false,
        guaranteed: None,
    };
    if coverage.last_import_outcome == ImportOutcome::InProgress {
        return unknown;
    }
    let pool = data
        .pools
        .iter()
        .find(|p| p.card_pool_type == card_pool_type);
    let mut history: Vec<_> = pulls
        .iter()
        .filter(|p| {
            p.card_pool_type == card_pool_type
                && coverage.gap_ends_at.is_none_or(|gap| p.pulled_at >= gap)
        })
        .collect();
    let position = |p: &&ConvenePull| (p.pulled_at, p.time_ordinal);
    history.sort_unstable_by_key(position);
    history.dedup();
    if history
        .windows(2)
        .any(|pair| position(&pair[0]) == position(&pair[1]))
    {
        return unknown;
    }

    // shortcut: until banners identify a collab, only the latest banner proves shared pity.
    if matches!(card_pool_type, 10 | 11) {
        let Some(latest) = history.last().and_then(|p| covering(p, banners)) else {
            return unknown;
        };
        if let Some(i) = history
            .iter()
            .rposition(|p| !covering(p, banners).is_some_and(|b| std::ptr::eq(b, latest)))
        {
            history.drain(..=i);
        }
    }

    let five = history.iter().rposition(|p| p.quality_level == 5);
    let count = five.map_or(history.len(), |i| history.len() - i - 1);
    // Reaching hard pity without a five-star contradicts the supplied history.
    if pool
        .and_then(|p| p.five_star_pity_pulls)
        .is_some_and(|limit| count >= usize::from(limit))
    {
        return unknown;
    }
    ConveneState {
        pity: count as u32,
        pity_exact: five.is_some(),
        guaranteed: five.and_then(|i| {
            let pull = history[i];
            guarantee(data, pool?, pull, covering(pull, banners)?)
        }),
        ..unknown
    }
}
