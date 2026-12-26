use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A main stat or substat key, as written in WOS JSON.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum StatKey {
    HpFlat,
    HpPct,
    AtkFlat,
    AtkPct,
    DefFlat,
    DefPct,
    CritRate,
    CritDmg,
    EnergyRegen,
    BasicDmg,
    HeavyDmg,
    SkillDmg,
    LiberationDmg,
    HealingBonus,
    GlacioDmg,
    FusionDmg,
    ElectroDmg,
    AeroDmg,
    SpectroDmg,
    HavocDmg,
}

impl StatKey {
    pub(crate) fn is_main_only(self) -> bool {
        matches!(
            self,
            StatKey::HealingBonus
                | StatKey::GlacioDmg
                | StatKey::FusionDmg
                | StatKey::ElectroDmg
                | StatKey::AeroDmg
                | StatKey::SpectroDmg
                | StatKey::HavocDmg
        )
    }
}

/// One rolled stat. Percentages keep their displayed value: 8.6% is `8.6`.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct StatRoll {
    pub key: StatKey,
    pub value: f64,
}

impl StatRoll {
    pub fn multiplier(self) -> f64 {
        match self.key {
            StatKey::HpFlat | StatKey::AtkFlat | StatKey::DefFlat => self.value,
            _ => self.value / 100.0,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_converts_to_multiplier() {
        let roll = StatRoll {
            key: StatKey::CritRate,
            value: 8.6,
        };
        assert_eq!(roll.multiplier(), 0.086);
        for key in [StatKey::HpFlat, StatKey::AtkFlat, StatKey::DefFlat] {
            assert_eq!(StatRoll { key, value: 42.0 }.multiplier(), 42.0);
        }
    }

    #[test]
    fn stat_roll_uses_wos_json_names() {
        let json = r#"{"key":"crit_rate","value":8.6}"#;
        let roll: StatRoll = serde_json::from_str(json).unwrap();
        assert_eq!(
            roll,
            StatRoll {
                key: StatKey::CritRate,
                value: 8.6
            }
        );
        assert_eq!(serde_json::to_string(&roll).unwrap(), json);
    }

    #[test]
    fn unknown_stat_key_is_rejected() {
        assert!(serde_json::from_str::<StatRoll>(r#"{"key":"luck","value":1}"#).is_err());
    }
}
