use wuwakit_schema::{EchoObservation, GameDataBundle, ValidationCode, ValidationError};

pub(crate) fn echo(
    reading: EchoObservation,
    patch: &GameDataBundle,
) -> Result<EchoObservation, Vec<ValidationError>> {
    let tables = &patch.echo_tables;
    if let (Some(rarity), Some(level), Some(rolls)) =
        (reading.rarity, reading.level, &reading.substats)
        && !rolls.is_empty()
    {
        let costs = tables
            .costs
            .iter()
            .find(|c| c.rarity_stars == rarity)
            .ok_or_else(|| {
                vec![ValidationError {
                    code: ValidationCode::MissingPatchData,
                    path: "substats".into(),
                    message: "Missing slot unlock levels".into(),
                }]
            })?;
        let open = costs
            .slot_unlock_levels
            .partition_point(|&unlock| unlock <= level);
        if rolls.len() > open {
            return Err(vec![ValidationError {
                code: ValidationCode::TooManySubstats,
                path: "substats".into(),
                message: format!("At most {open} slots are open"),
            }]);
        }
    }
    // Merge checks legal tiers, level, duplicate keys and the displayed main curve. A
    // value next to a tier stays deferred: the game shows exact tiers, so it is a misread digit.
    reading.clone().merge(Default::default(), &[], patch)?;
    Ok(reading)
}

// Validate the hidden level against possible curves without reporting a guess.
pub(crate) fn panel(
    reading: EchoObservation,
    cost: u8,
    open: usize,
    slots: usize,
    patch: &GameDataBundle,
) -> Option<EchoObservation> {
    let valid = patch
        .echo_tables
        .main_stats
        .iter()
        .filter(|row| {
            row.cost == cost
                && patch.echo_tables.costs.iter().any(|costs| {
                    costs.rarity_stars == row.rarity_stars
                        && costs.slot_unlock_levels.len() == slots
                        && costs
                            .slot_unlock_levels
                            .partition_point(|&unlock| unlock <= row.level)
                            == open
                })
                && reading.level.is_none_or(|level| level == row.level)
        })
        .any(|row| {
            echo(
                EchoObservation {
                    rarity: Some(row.rarity_stars),
                    level: Some(row.level),
                    ..reading.clone()
                },
                patch,
            )
            .is_ok()
        });
    valid.then_some(reading)
}

// The modal has no catalog ID for EchoObservation::merge. All rolls must
// belong to a single rarity, even though the modal does not identify it.
pub(crate) fn new_rolls(rolls: &[wuwakit_schema::StatRoll], patch: &GameDataBundle) -> bool {
    !rolls.is_empty()
        && patch.echo_tables.costs.iter().any(|costs| {
            let rarity = costs.rarity_stars;
            rolls.len() <= costs.slot_unlock_levels.len()
                && rolls.iter().enumerate().all(|(i, roll)| {
                    !rolls[..i].iter().any(|r| r.key == roll.key)
                        && patch.echo_tables.substats.iter().any(|tier| {
                            tier.rarity_stars == rarity
                                && tier.key == roll.key
                                && tier.values.contains(&roll.value)
                        })
                })
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use wuwakit_schema::{StatKey::CritRate, StatRoll, ValidationCode::*};

    #[test]
    fn result_requires_distinct_exact_tiers() {
        let patch: GameDataBundle =
            serde_json::from_str(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
        let roll = StatRoll {
            key: CritRate,
            value: 8.6,
        };
        assert!(new_rolls(&[roll], &patch));
        assert!(!new_rolls(&[roll, roll], &patch));
        assert!(!new_rolls(&[StatRoll { value: 8.5, ..roll }], &patch));
    }

    #[test]
    fn validates_the_whole_reading() {
        let mut patch: GameDataBundle =
            serde_json::from_str(include_str!("../../../tests/golden/bundle/valid.json")).unwrap();
        let curve = &mut patch.echo_tables.main_stats[0];
        curve.level = 10;
        let reading = EchoObservation {
            echo_id: Some(patch.entities.echoes[0].id),
            cost: Some(curve.cost),
            rarity: Some(curve.rarity_stars),
            level: Some(curve.level),
            main_stat: Some(curve.variable[0]),
            ..Default::default()
        };
        let hidden = EchoObservation {
            level: None,
            rarity: None,
            cost: None,
            ..reading.clone()
        };
        let cost = reading.cost.unwrap();
        assert_eq!(
            panel(hidden.clone(), cost, 2, 5, &patch),
            Some(hidden.clone())
        );
        assert!(panel(hidden, cost, 3, 5, &patch).is_none());
        let roll = |value| StatRoll {
            key: CritRate,
            value,
        };
        for (values, expected) in [
            (vec![8.6], Ok(8.6)),
            (vec![8.5], Err(InvalidStatValue)),
            (vec![86.0], Err(InvalidStatValue)),
            (vec![7.8], Err(InvalidStatValue)),
            (vec![7.0, 8.6], Err(DuplicateSubstat)),
            (vec![7.0, 8.6, 7.0], Err(TooManySubstats)),
        ] {
            let mut input = reading.clone();
            input.substats = Some(values.iter().copied().map(roll).collect());
            let actual = echo(input, &patch)
                .map(|r| r.substats.unwrap()[0].value)
                .map_err(|errors| errors[0].code);
            assert_eq!(actual, expected, "{values:?}");
        }
        let mut invalid = reading.clone();
        invalid.level = Some(26);
        assert_eq!(echo(invalid, &patch).unwrap_err()[0].code, InvalidLevel);
        let mut invalid = reading.clone();
        invalid.main_stat.as_mut().unwrap().value += 0.1;
        assert_eq!(echo(invalid, &patch).unwrap_err()[0].code, InvalidStatValue);
    }
}
