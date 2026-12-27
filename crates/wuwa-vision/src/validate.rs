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
