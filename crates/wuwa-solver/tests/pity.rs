use wuwakit_schema::{
    ConfirmedBanner, ConveneCoverage, ConvenePull, ConveneState, ImportOutcome, TimeBasis,
    bundle::convene::{Convene, Guarantee},
};
use wuwakit_solver::pity::pity;

fn rules(id: u8) -> Convene {
    let source: serde_json::Value =
        serde_json::from_str(include_str!("../../../scripts/ingest/content/convene.json")).unwrap();
    let mut rules: Convene = serde_json::from_value(serde_json::json!({
        "pools": source["pools"], "servers": [], "standardFiveStars": [
            {"resourceId":1104,"kind":"resonator","sinceUtcMs":1000}
        ]
    }))
    .unwrap();
    rules.pools.retain(|p| p.card_pool_type == id);
    rules
}

fn coverage(id: u8) -> ConveneCoverage {
    ConveneCoverage {
        card_pool_type: id,
        oldest_pull_at: None,
        last_import_at: 5000,
        last_import_outcome: ImportOutcome::Complete,
        gap_ends_at: None,
    }
}

fn pull(id: u8, at: i64, resource: u32) -> ConvenePull {
    ConvenePull {
        card_pool_type: id,
        pulled_at: at,
        resource_id: resource,
        quality_level: if resource == 0 { 3 } else { 5 },
        time_ordinal: 0,
        raw_server_time: "1970-01-01 10:00:00".into(),
        server_region: "test".into(),
        name: String::new(),
        pull_hash: format!("{at:064x}"),
    }
}

fn banner(id: u8) -> ConfirmedBanner {
    ConfirmedBanner {
        card_pool_type: id,
        featured_ids: vec![1306],
        starts_at: 0,
        ends_at: 5000,
        starts_basis: TimeBasis::Utc,
        ends_basis: TimeBasis::Utc,
    }
}

fn state(pity: u32, pity_exact: bool, guaranteed: Option<bool>) -> ConveneState {
    ConveneState {
        card_pool_type: 1,
        pity,
        pity_exact,
        guaranteed,
    }
}

#[test]
fn incomplete_import_may_hide_a_newer_five() {
    let mut row = coverage(1);
    row.last_import_outcome = ImportOutcome::InProgress;
    assert_eq!(
        pity(
            &rules(1),
            &row,
            &[pull(1, 1000, 1104), pull(1, 2000, 0)],
            &[banner(1)]
        ),
        state(0, false, None)
    );
}

#[test]
fn failed_refresh_keeps_exact_stored_history() {
    let mut row = coverage(1);
    row.last_import_outcome = ImportOutcome::Failed;
    assert_eq!(
        pity(
            &rules(1),
            &row,
            &[pull(1, 2000, 0), pull(1, 1000, 1104), pull(2, 3000, 1306)],
            &[banner(1)]
        ),
        state(1, true, Some(true))
    );
}

#[test]
fn no_five_is_a_lower_bound() {
    assert_eq!(
        pity(&rules(1), &coverage(1), &[pull(1, 1000, 0)], &[banner(1)]),
        state(1, false, None)
    );
}

#[test]
fn gap_excludes_an_old_loss_and_includes_its_boundary() {
    let mut row = coverage(1);
    row.gap_ends_at = Some(2000);
    let mut pulls = [pull(1, 1000, 1104), pull(1, 2000, 0)];
    assert_eq!(
        pity(&rules(1), &row, &pulls, &[banner(1)]),
        state(1, false, None)
    );
    pulls[1] = pull(1, 2000, 1306);
    assert_eq!(
        pity(&rules(1), &row, &pulls, &[banner(1)]),
        state(0, true, Some(false))
    );
}

#[test]
fn latest_five_in_reversed_ten_pull_clears_loss() {
    let pulls: Vec<_> = (0..10)
        .rev()
        .map(|i| ConvenePull {
            time_ordinal: i,
            pull_hash: format!("{i:064x}"),
            ..pull(
                1,
                1000,
                match i {
                    2 => 1104,
                    6 => 1306,
                    _ => 0,
                },
            )
        })
        .collect();
    assert_eq!(
        pity(&rules(1), &coverage(1), &pulls, &[banner(1)]),
        state(3, true, Some(false))
    );
}

#[test]
fn switch_uses_raw_server_start_and_converted_utc_end() {
    let old = ConfirmedBanner {
        ends_at: 36_000_000,
        ends_basis: TimeBasis::Server,
        ..banner(1)
    };
    let new = ConfirmedBanner {
        starts_at: 36_000_000,
        starts_basis: TimeBasis::Server,
        featured_ids: vec![1104],
        ..banner(1)
    };
    assert_eq!(
        pity(&rules(1), &coverage(1), &[pull(1, 1000, 1104)], &[new, old]),
        state(0, true, Some(false))
    );
}

#[test]
fn no_banner_or_unknown_rule_cannot_decide() {
    let pulls = [pull(1, 1000, 1104)];
    let mut data = rules(1);
    assert_eq!(pity(&data, &coverage(1), &pulls, &[]), state(0, true, None));
    data.pools[0].guarantee = Guarantee::Unknown;
    assert_eq!(
        pity(&data, &coverage(1), &pulls, &[banner(1)]),
        state(0, true, None)
    );
}

#[test]
fn weapon_is_always_featured_only_with_evidence() {
    let data = rules(2);
    let row = coverage(2);
    let pulls = [pull(2, 1000, 1306)];
    assert_eq!(
        pity(&data, &row, &pulls, &[banner(2)]).guaranteed,
        Some(true)
    );
    assert_eq!(pity(&data, &row, &pulls, &[]).guaranteed, None);
    assert_eq!(pity(&data, &row, &[], &[banner(2)]).guaranteed, None);
}

#[test]
fn standard_only_from_effective_instant() {
    for id in [1, 8, 10, 12] {
        let data = rules(id);
        for (at, expected) in [(999, None), (1000, Some(true))] {
            assert_eq!(
                pity(&data, &coverage(id), &[pull(id, at, 1104)], &[banner(id)]).guaranteed,
                expected
            );
        }
    }
}

#[test]
fn collab_cannot_carry_a_loss_between_banners() {
    for id in [10, 11] {
        let old = ConfirmedBanner {
            ends_at: 2000,
            ..banner(id)
        };
        let new = ConfirmedBanner {
            starts_at: 2000,
            ..banner(id)
        };
        let result = pity(
            &rules(id),
            &coverage(id),
            &[pull(id, 1000, 1104), pull(id, 2000, 0)],
            &[old, new],
        );
        assert_eq!(
            (result.pity, result.pity_exact, result.guaranteed),
            (1, false, None)
        );
    }
}

#[test]
fn impossible_streak_at_pool_limit_does_not_prove_a_guarantee() {
    let mut data = rules(1);
    data.pools[0].five_star_pity_pulls = Some(2);
    let pulls = [pull(1, 1000, 1104), pull(1, 2000, 0), pull(1, 3000, 0)];
    assert_eq!(
        pity(&data, &coverage(1), &pulls, &[banner(1)]),
        state(0, false, None)
    );
}

#[test]
fn missing_ordinal_may_hide_a_five() {
    let mut last = pull(1, 1000, 0);
    last.time_ordinal = 2;
    let run = |pulls: &[ConvenePull]| pity(&rules(1), &coverage(1), pulls, &[banner(1)]);
    let broken = [pull(1, 1000, 1306), last.clone()];
    assert_eq!(run(&broken), state(1, false, None));
    let later = [
        pull(1, 1000, 0),
        last,
        pull(1, 2000, 1306),
        pull(1, 3000, 0),
    ];
    assert_eq!(run(&later), state(1, true, Some(false)));
    let conflict = [pull(1, 1000, 1306), pull(1, 1000, 0), pull(1, 2000, 0)];
    assert_eq!(run(&conflict), state(1, false, None));
}

#[test]
fn two_regions_never_share_one_count() {
    let mut other = pull(1, 2000, 9);
    other.server_region = "elsewhere".into();
    let history = [pull(1, 1000, 9), other];
    let result = pity(&rules(1), &coverage(1), &history, &[]);
    assert_eq!(result, state(0, false, None));
}
