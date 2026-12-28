//! Project completed dashboard jobs onto the planner's allowlist.
use super::*;
use std::collections::{BTreeMap, BTreeSet};
use wuwakit_schema::{
    AccountDiagnostic, ConfirmedBanner, ConveneCoverage, ConvenePull, DIAGNOSTIC_SCHEMA_VERSION,
    DiagnosticBuild, DiagnosticCoverage, DiagnosticRoster, EchoCandidate, ExactTuning, FullTuning,
    ResonatorDamage, SquadDiagnostic, StatRoll, TuningResult, WeightedSquad, WosDocument,
    waveplate::Plan,
};

pub enum Action<'a> {
    Farming(&'a Plan),
    Cleanup(&'a BTreeMap<Uuid, TuningResult>),
    Endgame {
        squads: &'a [SquadDiagnostic],
        requests: &'a [WeightedSquad],
    },
    Card(u32),
    Pulls {
        coverage: &'a [ConveneCoverage],
        pulls: &'a [ConvenePull],
        banners: &'a [ConfirmedBanner],
    },
}

fn limit<T>(rows: &mut Vec<T>, max: usize, path: &str, truncated: &mut Vec<String>) {
    if rows.len() > max {
        rows.truncate(max);
        truncated.push(path.into());
    }
}

pub fn diagnostic(
    bundle: &GameDataBundle,
    account: &WosDocument,
    snapshot: &SolverSnapshot,
    action: Action<'_>,
) -> Result<AccountDiagnostic, ScoreError> {
    let mut result = AccountDiagnostic {
        schema_version: DIAGNOSTIC_SCHEMA_VERSION,
        patch: bundle.patch.clone(),
        active_endgame: None,
        squad_diagnostics: None,
        top_unrolled_echo_candidates: None,
        waveplate_roi_ranking: None,
        convene_state: None,
        budget: None,
        confirmed_banners: None,
        coverage: DiagnosticCoverage {
            unknown_fields: vec!["echoes".into()],
            pools_with_gaps: vec![],
            unknown_materials: vec![],
            truncated_fields: vec![],
        },
        roster: None,
        builds: None,
        relevant_meta_guides: None,
    };
    let gaps = &mut result.coverage;
    let mut fields = diagnostics(snapshot);
    let card_snapshot = match action {
        Action::Card(id) if !snapshot.resonators.iter().any(|r| r.resonator_id == id) => {
            match SolverSnapshot::build(account, bundle, &[id]) {
                Ok(card) => Some(card),
                Err(issues) => {
                    fields.extend(
                        issues
                            .into_iter()
                            .filter(|f| f.record == SnapshotRecord::Resonator(id)),
                    );
                    None
                }
            }
        }
        _ => None,
    };
    let snapshot = card_snapshot.as_ref().unwrap_or(snapshot);
    for field in &fields {
        let prefix = match field.record {
            SnapshotRecord::Resonator(_) => continue,
            SnapshotRecord::Weapon(_) => "weapons",
            SnapshotRecord::Echo(_) => "echoes",
        };
        gaps.unknown_fields.push(format!("{prefix}.{}", field.path));
    }
    match action {
        Action::Farming(plan) => {
            let upgrades = &plan.upgrades;
            gaps.unknown_materials = upgrades
                .ranked
                .iter()
                .chain(&upgrades.free)
                .chain(&upgrades.unranked)
                .map(|u| &u.estimate)
                .chain(plan.unavailable.iter().map(|(_, _, e)| e))
                .flat_map(|e| e.assumed_zero.iter().copied())
                .chain(plan.scheduled_assumed_zero.iter().copied())
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect();
            let mut rows = plan.ranking.clone();
            let mut budget = plan.budget.clone();
            limit(
                &mut rows,
                12,
                "waveplateRoiRanking",
                &mut gaps.truncated_fields,
            );
            limit(
                &mut budget.schedule,
                32,
                "budget.schedule",
                &mut gaps.truncated_fields,
            );
            limit(
                &mut gaps.unknown_materials,
                64,
                "coverage.unknownMaterials",
                &mut gaps.truncated_fields,
            );
            result.waveplate_roi_ranking = Some(rows);
            result.budget = Some(budget);
        }
        Action::Cleanup(results) => {
            let mut candidates = vec![];
            for echo in &account.echoes {
                let Some(tuning) = results.get(&echo.instance_id) else {
                    gaps.unknown_fields.push("topUnrolledEchoCandidates".into());
                    continue;
                };
                let TuningResult::Advice { fits, verdict, .. } = tuning else {
                    if matches!(tuning, TuningResult::NoTuningData {}) {
                        gaps.unknown_fields.push("echoes.tuning".into());
                    }
                    continue;
                };
                let Some(fit) = fits.first() else {
                    gaps.unknown_fields.push("echoes.bestFit".into());
                    continue;
                };
                let (Some(sonata), Some(level)) = (echo.sonata_id, echo.level) else {
                    continue;
                };
                if echo.locked.is_none() {
                    gaps.unknown_fields.push("echoes.locked".into());
                }
                candidates.push(EchoCandidate {
                    instance_id: echo.instance_id,
                    sonata,
                    level,
                    locked: echo.locked,
                    best_fit: fit.resonator_id,
                    verdict: *verdict,
                    next_tune: fit.next_tune.clone(),
                    full_tuning: fit.full_tuning.clone(),
                });
            }
            let chance = |row: &EchoCandidate| match row.full_tuning {
                FullTuning::Estimated {
                    upgrade_probability,
                    ..
                }
                | FullTuning::Exact(ExactTuning::WithBaseline {
                    upgrade_probability,
                    ..
                }) => upgrade_probability,
                FullTuning::Exact(ExactTuning::NoBaseline { .. }) => -1.,
            };
            candidates.sort_by(|a, b| {
                chance(b)
                    .total_cmp(&chance(a))
                    .then(a.instance_id.cmp(&b.instance_id))
            });
            limit(
                &mut candidates,
                10,
                "topUnrolledEchoCandidates",
                &mut gaps.truncated_fields,
            );
            result.top_unrolled_echo_candidates = Some(candidates);
        }
        Action::Endgame { squads, requests } => {
            result.squad_diagnostics = Some(squads.to_vec());
            // Team search orders squads by weight, independently of request order.
            let mut builds = Vec::new();
            for request in requests {
                let scenario = bundle
                    .scenarios
                    .iter()
                    .find(|s| s.id == request.scenario)
                    .ok_or_else(|| invalid("squads.scenario", ValidationCode::InvalidField))?;
                let mut ids = scenario.resonator_ids.clone();
                ids.sort_unstable();
                let current = ids
                    .iter()
                    .map(|&id| current_build(bundle, snapshot, id))
                    .collect::<Option<Vec<_>>>();
                let damage = if let (Some(&target), Some(team)) = (ids.first(), current) {
                    ScenarioPlan::new(bundle, target, &scenario.id, request.stage.as_ref())?
                        .with_unlocks(&snapshot.unlocks)
                        .for_team()
                        .evaluate(&team)?
                        .resonators
                } else {
                    Vec::new()
                };
                for id in ids {
                    builds.push(build(
                        bundle,
                        account,
                        snapshot,
                        id,
                        &fields,
                        Some((&scenario.id, &damage)),
                    )?);
                }
            }
            builds.sort_by_key(|row| row.resonator_id);
            result.builds = Some(builds);
        }
        Action::Card(id) => {
            result.builds = Some(vec![build(bundle, account, snapshot, id, &fields, None)?]);
        }
        Action::Pulls {
            coverage,
            pulls,
            banners,
        } => {
            let mut pools = BTreeMap::new();
            for entry in coverage {
                let id = entry.card_pool_type;
                if pools
                    .insert(
                        id,
                        crate::pity::pity(&bundle.convene, entry, pulls, banners),
                    )
                    .is_some()
                {
                    return Err(invalid(
                        "coverage.cardPoolType",
                        ValidationCode::InvalidField,
                    ));
                }
                if entry.gap_ends_at.is_some() {
                    gaps.pools_with_gaps.push(id);
                }
            }
            if bundle
                .convene
                .pools
                .iter()
                .any(|p| !pools.contains_key(&p.card_pool_type))
            {
                gaps.unknown_fields.push("conveneState".into());
            }
            gaps.pools_with_gaps.sort_unstable();
            let mut states = pools.into_values().collect();
            limit(&mut states, 24, "conveneState", &mut gaps.truncated_fields);
            result.convene_state = Some(states);
            let mut owned_ids = account
                .resonators
                .iter()
                .map(|r| r.resonator_id)
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect();
            limit(
                &mut owned_ids,
                128,
                "roster.ownedIds",
                &mut gaps.truncated_fields,
            );
            result.roster = Some(DiagnosticRoster {
                owned_ids,
                target_ids: vec![],
            });
        }
    }
    // Keep section gaps ahead of individual build fields when coverage is capped.
    gaps.unknown_fields.sort();
    gaps.unknown_fields.dedup();
    if let Some(builds) = &result.builds {
        for row in builds {
            gaps.unknown_fields.extend(
                row.unknown_fields
                    .iter()
                    .map(|path| format!("resonators[{}].{path}", row.resonator_id)),
            );
        }
    }
    limit(
        &mut gaps.unknown_fields,
        48,
        "coverage.unknownFields",
        &mut gaps.truncated_fields,
    );
    Ok(result)
}

fn build(
    bundle: &GameDataBundle,
    account: &WosDocument,
    snapshot: &SolverSnapshot,
    id: u32,
    fields: &[UnknownField],
    squad: Option<(&str, &[ResonatorDamage])>,
) -> Result<DiagnosticBuild, ScoreError> {
    let r = account
        .resonators
        .iter()
        .find(|r| r.resonator_id == id)
        .ok_or_else(|| invalid("resonatorId", ValidationCode::MissingField))?;
    let mut weapons = account
        .weapons
        .iter()
        .filter(|w| w.equipped_by == Some(Some(id)));
    let weapon = weapons.next().filter(|_| weapons.next().is_none());
    let mut mains = account
        .echoes
        .iter()
        .filter(|e| e.equipped_by == Some(Some(id)) && e.equipped_slot == Some(1));
    let main = mains.next().filter(|_| mains.next().is_none());
    let mut row = DiagnosticBuild {
        resonator_id: id,
        level: r.level,
        resonance_chain: r.resonance_chain,
        weapon_id: weapon.map(|w| w.weapon_id),
        weapon_rank: weapon.and_then(|w| w.rank),
        main_echo_id: main.map(|e| e.echo_id),
        sonatas: BTreeMap::new(),
        final_stats: vec![],
        dps: None,
        scenario_id: None,
        unknown_fields: fields
            .iter()
            .filter(|f| f.record == SnapshotRecord::Resonator(id))
            .map(|f| f.path.clone())
            .collect(),
    };
    if row.weapon_id.is_none() {
        row.unknown_fields.push("weaponId".into());
    }
    if row.weapon_rank.is_none() {
        row.unknown_fields.push("weaponRank".into());
    }
    if let Some(current) = current_build(bundle, snapshot, id) {
        row.sonatas = current
            .final_stats()
            .map_err(ScoreError::Invalid)?
            .sonatas()
            .map(|s| (s.id, s.pieces))
            .collect();
        let stats = if let Some((scenario, damage)) = squad {
            row.scenario_id = Some(scenario.to_owned());
            row.dps = damage.iter().find(|r| r.resonator_id == id).map(|r| r.dps);
            sheet(&current)?
        } else if let Ok(default) = resonator_default(bundle, id) {
            let run = Run::new(bundle, snapshot, id, &Search::default())?;
            let (stats, dps) = run.scorer.baseline.expect("current build was resolved");
            row.scenario_id = Some(default.scenario_id.clone());
            row.dps = Some(dps);
            stats
        } else {
            sheet(&current)?
        };
        row.final_stats = [HpFlat, AtkFlat, DefFlat, EnergyRegen, CritRate, CritDmg]
            .map(|key| StatRoll {
                key,
                value: match key {
                    HpFlat | AtkFlat | DefFlat => stats[key],
                    _ => stats[key] * 100.,
                },
            })
            .into();
    } else {
        row.unknown_fields.push("finalStats".into());
        if row.main_echo_id.is_none() {
            row.unknown_fields.push("mainEchoId".into());
        }
        let worn: Vec<_> = account
            .echoes
            .iter()
            .filter(|e| e.equipped_by == Some(Some(id)))
            .collect();
        if worn.is_empty()
            || worn.len() > 5
            || (worn.len() < 5 && account.echoes.iter().any(|e| e.equipped_by.is_none()))
            || worn
                .iter()
                .any(|e| e.sonata_id.is_none() || e.validate_against_patch(bundle).is_err())
        {
            row.unknown_fields.push("sonatas".into());
        } else {
            for (set, _) in worn
                .iter()
                .filter_map(|e| Some((e.sonata_id?, e.echo_id)))
                .collect::<BTreeSet<_>>()
            {
                *row.sonatas.entry(set).or_default() += 1;
            }
        }
    }
    if row.dps.is_none() {
        row.unknown_fields.push("dps".into());
    }
    row.unknown_fields.sort();
    row.unknown_fields.dedup();
    Ok(row)
}
