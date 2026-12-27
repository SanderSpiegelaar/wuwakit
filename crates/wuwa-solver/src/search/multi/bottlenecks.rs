use super::*;
use wuwakit_schema::Bottleneck;

pub(super) fn report<'a>(
    bundle: &'a GameDataBundle,
    snapshot: &'a SolverSnapshot,
    team: &Team<'a>,
    members: &[Member<'a>],
) -> Result<Vec<Bottleneck>, ScoreError> {
    let mut issues = Vec::new();
    let members = &members[team.offset..team.offset + team.ids.len()];
    let mut builds = Vec::with_capacity(members.len());
    for member in members {
        let resonator = member.id;
        let Some(build) = current_build(bundle, snapshot, resonator) else {
            continue;
        };
        let defaults = resonator_default(bundle, resonator).map_err(ScoreError::Unsupported)?;
        let target = member
            .request
            .energy_regen_floor_pct
            .unwrap_or(defaults.energy_regen_floor_pct);
        let current = sheet(&build)?[EnergyRegen];
        if current + 1e-9 < target / 100. {
            issues.push(Bottleneck::ErShortfall {
                resonator,
                current: current * 100.,
                target,
            });
        }
        builds.push(build);
    }
    let Some(base) = team.current.filter(|&dps| dps > 0.) else {
        return Ok(issues);
    };
    for i in 0..builds.len() {
        let resonator = builds[i].resonator_id();
        let state = snapshot
            .resonators
            .iter()
            .find(|r| r.resonator_id == resonator)
            .unwrap();
        let kit = bundle
            .entities
            .resonators
            .iter()
            .find(|r| r.id == resonator)
            .unwrap();
        let mut echoes: Vec<_> = snapshot
            .echoes
            .iter()
            .filter(|e| e.owner == EquipmentOwner::Equipped(resonator))
            .collect();
        echoes.sort_by_key(|e| (e.slot != Some(1), e.instance_id));
        let mut best: Option<(f64, Uuid)> = None;
        let original = builds[i].clone();
        for weapon in &snapshot.weapons {
            // Only current wearers in this squad reserve their weapons.
            if matches!(weapon.owner, EquipmentOwner::Equipped(id) if team.ids.contains(&id))
                || !bundle
                    .entities
                    .weapons
                    .iter()
                    .any(|w| w.id == weapon.weapon_id && w.weapon_type == kit.weapon_type)
            {
                continue;
            }
            builds[i] = Build::new(bundle, state, weapon, &echoes).map_err(ScoreError::Invalid)?;
            let trial = (team.plan.score(&builds)?, weapon.instance_id);
            if trial.0 > base
                && best.is_none_or(|b| trial.0 > b.0 || trial.0 == b.0 && trial.1 < b.1)
            {
                best = Some(trial);
            }
        }
        builds[i] = original;
        if let Some((best, instance_id)) = best {
            issues.push(Bottleneck::SuboptimalWeaponAssignment {
                resonator,
                instance_id,
                delta_pct: (best - base) / base * 100.,
            });
        }
    }
    Ok(issues)
}
