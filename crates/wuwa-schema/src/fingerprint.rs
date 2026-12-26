use std::fmt::Write;

use sha2::{Digest, Sha256};

use crate::{EchoItem, StatRoll};

pub type Fingerprint = String;

pub(crate) fn tenths(value: f64) -> Option<u64> {
    let scaled = value * 10.0;
    let integer = scaled.round();
    (integer >= 1.0 && integer < 2_f64.powi(53) && (scaled - integer).abs() <= 1e-7)
        .then_some(integer as u64)
}

fn stat(roll: StatRoll) -> Option<String> {
    let key = serde_json::to_value(roll.key).ok()?;
    Some(format!("{}:{}", key.as_str()?, tenths(roll.value)?))
}

/// SHA-256 of the displayed Echo state, in lowercase hex. Identical Echoes
/// share this hint. Use the instance UUID for identity.
///
/// Hash UTF-8 bytes with no whitespace or final newline. Join `v1`, Echo ID,
/// cost, rarity, Sonata ID, level, main stat and each substat with `|`.
/// Integers are unsigned decimal without padding. Each stat is its WOS
/// snake_case key, a colon and the displayed value in tenths (8.6% → 86).
/// Substats follow ASCII key order. Known empty substats append nothing.
/// Missing inputs or invalid stat values return `None`. Positive tenths must
/// fit in a safe integer (< 2^53), allowing 1e-8 noise in the displayed value.
///
/// For Echo 6001 with 12.1% Crit Rate, 8.6% ATK and 320 HP, the bytes
/// `v1|6001|4|5|12|10|crit_rate:121|atk_pct:86|hp_flat:3200` give
/// `41baa235e4f54d8349fb9a5f09ba8262fde0e19d575aaa872a1ccde9eb398f6d`.
pub fn fingerprint(echo: &EchoItem) -> Option<Fingerprint> {
    let mut input = format!(
        "v1|{}|{}|{}|{}|{}|{}",
        echo.echo_id,
        echo.cost?,
        echo.rarity?,
        echo.sonata_id?,
        echo.level?,
        stat(echo.main_stat?)?
    );
    let mut substats = echo
        .substats
        .as_ref()?
        .iter()
        .copied()
        .map(stat)
        .collect::<Option<Vec<_>>>()?;
    substats.sort_unstable();
    for roll in substats {
        input.push('|');
        input.push_str(&roll);
    }
    let mut hex = String::with_capacity(64);
    for byte in Sha256::digest(input) {
        write!(hex, "{byte:02x}").ok()?;
    }
    Some(hex)
}
