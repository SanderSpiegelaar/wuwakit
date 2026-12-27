use wuwakit_schema::{EchoObservation, GameDataBundle, ValidationCode, ValidationError};

pub(crate) fn echo(
    mut reading: EchoObservation,
    patch: &GameDataBundle,
) -> Result<EchoObservation, Vec<ValidationError>> {
    let tables = &patch.echo_tables;
    if let (Some(rarity), Some(level), Some(rolls)) =
        (reading.rarity, reading.level, &mut reading.substats)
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
        for roll in rolls {
            if let Some(tiers) = tables
                .substats
                .iter()
                .find(|t| t.rarity_stars == rarity && t.key == roll.key)
            {
                roll.value = snap(roll.value, &tiers.values);
            }
        }
    }
    // Merge checks unsnapped values, level, duplicate keys and the displayed main curve.
    reading.clone().merge(Default::default(), &[], patch)?;
    Ok(reading)
}

fn snap(value: f64, tiers: &[f64]) -> f64 {
    // One displayed tenth. Disable correction if a patch narrows any gap to two tenths.
    let tenths = value * 10.0;
    if tiers.windows(2).any(|p| p[1] * 10.0 - p[0] * 10.0 <= 2.0) {
        return value;
    }
    tiers
        .iter()
        .copied()
        .find(|tier| (tier * 10.0 - tenths).abs() <= 1.0)
        .unwrap_or(value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use wuwakit_schema::{StatKey::CritRate, StatRoll, ValidationCode::*};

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
        let roll = |value| StatRoll {
            key: CritRate,
            value,
        };
        for (values, expected) in [
            (vec![8.6], Ok(8.6)),
            (vec![8.5], Ok(8.6)),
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

        patch.echo_tables.substats[0].values = vec![8.4, 8.6];
        let mut ambiguous = reading;
        ambiguous.substats = Some(vec![roll(8.5)]);
        assert_eq!(
            echo(ambiguous, &patch).unwrap_err()[0].code,
            InvalidStatValue
        );
    }
}
