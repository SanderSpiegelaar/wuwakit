use super::*;
use wuwakit_schema::{ExactTuning, FullTuning, TuningResult};
use wuwakit_solver::search::value::Advice;

#[test]
#[ignore = "release with WUWA_PROBE_BUNDLE, WUWA_PARALLEL=0 or 1"]
fn tuning_probe() {
    let b = bundle();
    let mut s = bag(&b, 3000, 10);
    for (id, weapon) in [(1204, 21030026), (1503, 21050036)] {
        let (_, mut other) = fixture();
        let mut r = other.resonators.remove(0);
        r.resonator_id = id;
        r.minor_nodes = [false; 8];
        s.resonators.push(r);
        let mut w = other.weapons.remove(0);
        w.instance_id = Uuid::from_u128(id.into());
        w.weapon_id = weapon;
        w.owner = EquipmentOwner::Equipped(id);
        s.weapons.push(w);
    }
    let echo = s
        .echoes
        .iter_mut()
        .find(|e| e.cost == 1 && e.sonata_id == 7 && e.level < 5)
        .unwrap();
    echo.fingerprint = "0123456789abcdef".repeat(4);
    let id = echo.instance_id;
    let parallel = std::env::var("WUWA_PARALLEL").unwrap() == "1";
    let start = Instant::now();
    let advice = Advice::new(&b, &s, id, 12, Some(6)).unwrap();
    let result = if parallel {
        advice.parallel()
    } else {
        advice.start().finish()
    }
    .unwrap();
    eprintln!(
        "parallel={parallel} elapsed={:?} {result:?}",
        start.elapsed()
    );
    let TuningResult::Advice { fits, .. } = result else {
        panic!()
    };
    assert_eq!(fits.len(), 3);
    for fit in fits {
        assert!(matches!(
            fit.next_tune,
            ExactTuning::WithBaseline {
                shortlist_truncated: true,
                ..
            }
        ));
        assert!(matches!(
            fit.full_tuning,
            FullTuning::Estimated {
                shortlist_truncated: true,
                ..
            }
        ));
    }
}
