use super::{
    Frame, Label, Path, Result, Value,
    icons::{ACTIVE, BUNDLE, id},
};
use std::time::{Duration, Instant};
use wuwakit_schema::matching::{CaptureSession, ItemMatch};
use wuwakit_vision::{
    ocr::Ocr,
    screens::echo_bag::{Deferred, read, read_with_reason},
};

pub(super) struct Reader {
    pub(super) ocr: Ocr,
    times: Vec<Duration>,
}

impl Reader {
    pub(super) fn load() -> Result<Option<Self>> {
        let Some(path) = std::env::var_os("OCR_MODEL") else {
            return Ok(None);
        };
        let ocr = Ocr::load(
            Path::new(&path),
            "b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f",
        )?;
        Ok(Some(Self {
            ocr,
            times: Vec::new(),
        }))
    }

    pub(super) fn check(
        &mut self,
        frame: &Frame,
        label: &Label,
        raw: &Value,
        path: &Path,
    ) -> Result<()> {
        let start = Instant::now();
        let actual = read(frame, &mut self.ocr, &ACTIVE, &BUNDLE)?;
        self.times.push(start.elapsed());
        let Some(actual) = actual else {
            panic!("{path:?}: no Echo observation");
        };
        let provided = |key: &str| raw.get(key).is_some();
        if provided("echo_name") {
            assert_eq!(
                actual.echo_id,
                label.echo_name.as_deref().map(id),
                "{path:?}"
            );
        }
        if provided("sonata") {
            assert_eq!(
                actual.sonata_id,
                label
                    .sonata
                    .as_deref()
                    .map(|name| id(name).try_into().unwrap()),
                "{path:?}"
            );
        }
        if provided("cost") {
            assert_eq!(actual.cost, label.cost, "{path:?}");
        }
        if provided("rarity") {
            assert_eq!(actual.rarity, label.rarity, "{path:?}");
        }
        if provided("level") {
            assert_eq!(actual.level, label.level, "{path:?}");
        }
        if provided("main_stat") {
            assert_eq!(actual.main_stat, label.main_stat, "{path:?}");
        }
        if provided("substats") {
            assert_eq!(actual.substats, label.substats, "{path:?}");
        }
        if provided("equipped_by") {
            assert_eq!(
                actual.equipped_by,
                Some(label.equipped_by.as_deref().map(id)),
                "{path:?}"
            );
        }
        if provided("locked") {
            assert_eq!(actual.locked, label.locked, "{path:?}");
        }
        if provided("discarded") {
            assert_eq!(actual.discarded, label.discarded, "{path:?}");
        }
        assert_eq!(actual.equipped_slot, None, "{path:?}");
        assert_eq!(
            actual.match_item(&[], Some(&CaptureSession::default())),
            ItemMatch::New
        );
        if path.ends_with("echo_3c_lv5.png") {
            let bag = wuwakit_vision::screen::classify(frame).bag.unwrap();
            let row = bag.stats[2];
            let (w, _) = frame.size();
            let mut pixels = frame.rgb8().into_owned();
            for y in row.top..row.bottom {
                pixels
                    [(y * w + row.right - (row.right - row.left) / 5) * 3..(y * w + row.right) * 3]
                    .fill(0);
            }
            let hidden = super::screen::changed(frame, pixels)?;
            assert!(matches!(
                read_with_reason(&hidden, &mut self.ocr, &ACTIVE, &BUNDLE)?,
                Err(Deferred::Stat { .. } | Deferred::IncompleteStats)
            ));
        }
        Ok(())
    }
    pub(super) fn report(mut self) {
        if self.times.len() > 1 {
            self.times.remove(0);
            self.times.sort();
            println!(
                "Echo Bag after warm-up: {} frames, p50 {:?}, p95 {:?}",
                self.times.len(),
                self.times[self.times.len() / 2],
                self.times[(self.times.len() * 95).div_ceil(100) - 1]
            );
        }
    }
}
