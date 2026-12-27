use super::{
    Frame, Label, Path, Result,
    icons::{ACTIVE, BUNDLE, id},
};
use std::time::{Duration, Instant};
use wuwakit_schema::{
    EchoObservation,
    matching::{CaptureSession, ItemMatch},
};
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

    pub(super) fn check(&mut self, frame: &Frame, label: &Label, path: &Path) -> Result<()> {
        let expected = EchoObservation {
            echo_id: label.echo_name.as_deref().map(id),
            sonata_id: label
                .sonata
                .as_deref()
                .map(|name| id(name).try_into().unwrap()),
            cost: label.cost,
            rarity: label.rarity,
            level: label.level,
            main_stat: label.main_stat,
            substats: label.substats.clone(),
            equipped_by: Some(label.equipped_by.as_deref().map(id)),
            equipped_slot: None,
            locked: label.locked,
            discarded: label.discarded,
        };
        let start = Instant::now();
        let actual = read(frame, &mut self.ocr, &ACTIVE, &BUNDLE)?;
        self.times.push(start.elapsed());
        assert_eq!(actual.as_ref(), Some(&expected), "{path:?}");
        assert_eq!(
            actual
                .unwrap()
                .match_item(&[], Some(&CaptureSession::default())),
            ItemMatch::New
        );
        if path.ends_with("echo_3c_lv5.png") {
            let bag = wuwakit_vision::screen::classify(frame).bag.unwrap();
            let row = bag.stats[2];
            let (w, h) = frame.size();
            let mut pixels = frame.rgb8().into_owned();
            for y in row.top..row.bottom {
                pixels
                    [(y * w + row.right - (row.right - row.left) / 5) * 3..(y * w + row.right) * 3]
                    .fill(0);
            }
            let hidden = Frame::new(
                w,
                h,
                w * 3,
                super::PixelFormat::Rgb8,
                super::ColorEncoding::Srgb,
                frame.timestamp(),
                pixels,
            )?;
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
