use super::*;
use wuwakit_schema::bundle::{
    effects::EffectKind,
    entities::{DamageCategory, Element, HitKind, ScalingStat},
    scenarios::HitReference,
};

pub(super) fn used_stats(run: &Run<'_>, default: &ResonatorDefault) -> Vec<StatKey> {
    let mut keys = vec![EnergyRegen, CritRate];
    let mut add = |key| {
        if !keys.contains(&key) {
            keys.push(key);
        }
    };
    match &default.score {
        DefaultScore::StatWeights { weights } => {
            for (&key, &weight) in weights {
                if weight != 0. {
                    add(key);
                }
            }
        }
        DefaultScore::OwnDps {} => {
            add(CritDmg);
            let bundle = run.scorer.bundle;
            let entities = &bundle.entities;
            let id = run.scorer.state.resonator_id;
            let kit = entities.resonators.iter().find(|r| r.id == id).unwrap();
            let name = run.scorer.request.scenario.unwrap_or(&default.scenario_id);
            let scenario = bundle.scenarios.iter().find(|s| s.id == name).unwrap();
            // Include the entire kit for triggered hits. An Echo only deals
            // damage through an explicit scenario entry or extra-hit effect.
            let mains = entities.echoes.iter().filter(|e| {
                scenario.hits.iter().any(|h| {
                    h.resonator_id == id
                        && matches!(h.hit,HitReference::MainEcho{echo_id,..} if echo_id==e.id)
                }) || e
                    .entity
                    .effects
                    .iter()
                    .any(|f| matches!(f.effect, EffectKind::ExtraHits { .. }))
            });
            for hit in kit
                .hits
                .iter()
                .chain(mains.flat_map(|e| e.hits_by_rarity.values().flatten()))
            {
                let HitKind::Damage { category, element } = hit.kind else {
                    continue;
                };
                add(match hit.scaling_stat {
                    ScalingStat::Atk => AtkFlat,
                    ScalingStat::Hp => HpFlat,
                    ScalingStat::Def => DefFlat,
                    ScalingStat::EnergyRegen => EnergyRegen,
                });
                add(match element {
                    Element::Glacio => GlacioDmg,
                    Element::Fusion => FusionDmg,
                    Element::Electro => ElectroDmg,
                    Element::Aero => AeroDmg,
                    Element::Spectro => SpectroDmg,
                    Element::Havoc => HavocDmg,
                });
                match category {
                    DamageCategory::Basic => add(BasicDmg),
                    DamageCategory::Heavy => add(HeavyDmg),
                    DamageCategory::Skill => add(SkillDmg),
                    DamageCategory::Liberation => add(LiberationDmg),
                    _ => (),
                }
            }
        }
    }
    for (flat, pct) in [(AtkFlat, AtkPct), (HpFlat, HpPct), (DefFlat, DefPct)] {
        if keys.contains(&flat) {
            keys.push(pct);
        }
    }
    keys
}

pub(super) fn prune(run: &mut Run<'_>, default: &ResonatorDefault) {
    let keys = used_stats(run, default);
    let req = run.scorer.request;
    let owner = EquipmentOwner::Equipped(run.scorer.state.resonator_id);
    let needed = req.top.saturating_add(4);
    let group = |e: &&SolverEcho| (e.echo_id, e.cost, e.sonata_id);
    run.pool.sort_by_key(group);
    let mut keep = Vec::with_capacity(run.pool.len());
    for copies in run.pool.chunk_by(|a, b| group(a) == group(b)) {
        if copies.len() <= needed {
            keep.extend_from_slice(copies);
            continue;
        }
        let hits = &run
            .scorer
            .bundle
            .entities
            .echoes
            .iter()
            .find(|e| e.id == copies[0].echo_id)
            .unwrap()
            .hits_by_rarity;
        let stats: Vec<_> = copies.iter().map(|e| values(e)).collect();
        for (i, &item) in copies.iter().enumerate() {
            // Four dominant items may be occupied. Each other one yields a
            // different replacement, and worn items can still win on moves.
            let better = copies.iter().enumerate().filter(|&(j, other)| {
                // A better stat can leave the ranked score unchanged.
                (other.instance_id < item.instance_id || other.owner == owner)
                    && other.rarity >= item.rarity
                    && hits.get(&other.rarity) == hits.get(&item.rarity)
                    && keys
                        .iter()
                        .all(|&k| stats[j][k as usize] >= stats[i][k as usize])
            });
            if item.owner == owner
                || req.include.contains(&item.instance_id)
                || better.take(needed).count() < needed
            {
                keep.push(item);
            }
        }
    }
    run.pool = keep;
}
