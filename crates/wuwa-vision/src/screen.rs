use crate::{anchors::EchoBag, frame::Frame};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScreenState {
    EchoBag,
    EchoUpgrade,
    EchoTune,
    TuneResult,
    ResonatorAttributes,
    ResonatorForte,
    ResonatorChain,
    ResonatorEchoes,
    WeaponInventory,
    Unknown,
}

#[derive(Debug)]
pub struct Screen {
    pub state: ScreenState,
    /// Retained for diagnostics when a pointer overlaps a located field.
    pub bag: Option<EchoBag>,
    pub obstructed: bool,
}

pub(crate) struct Image<'a> {
    pub width: usize,
    pub height: usize,
    pub pixels: &'a [[u8; 3]],
}

impl<'a> Image<'a> {
    pub fn from_rgb(width: usize, height: usize, rgb: &'a [u8]) -> Self {
        Self {
            width,
            height,
            pixels: rgb.as_chunks::<3>().0,
        }
    }

    pub fn row(&self, y: usize) -> &[[u8; 3]] {
        &self.pixels[y * self.width..][..self.width]
    }

    // Sample a binary silhouette in thousandths of frame height. The menu
    // stays left-aligned while the result dialog stays centered on ultrawide.
    fn mask(&self, x: usize, y: usize, w: usize, h: usize, columns: usize, gold: bool) -> u64 {
        let rows = 64 / columns;
        let sample = |center, span, index, count| {
            ((center * 2 - span) * count + (2 * index + 1) * span) * self.height / (2000 * count)
        };
        let mut bits = 0;
        for i in 0..64 {
            let px = sample(x, w, i % columns, columns);
            let py = sample(y, h, i / columns, rows);
            let [r, g, b] = self.row(py)[px];
            if r > 182 && g > 170 && if gold { b < 190 } else { b > 165 } {
                bits |= 1 << i;
            }
        }
        bits
    }

    fn state(&self) -> ScreenState {
        use ScreenState::*;
        if self.width < self.height || self.height < 100 {
            return Unknown;
        }
        // 8x8 white header and highlighted gold tab masks from the SDR stills.
        // ResonatorEchoes awaits a confirmed header/tab pair.
        let header = self.mask(70, 63, 40, 40, 8, false);
        // Require both "Tuning Successful" and "Tap anywhere to close",
        // sampled as wide 16x4 masks.
        let center = self.width * 500 / self.height;
        let modal = (self.mask(center, 325, 310, 28, 16, false) ^ 0x7f0f798f790f0009).count_ones()
            <= 12
            && (self.mask(center, 930, 230, 18, 16, false) ^ 0xbadb939f9ebb0001).count_ones() <= 10;
        let mut menu = false;
        for (state, icon, y, tab) in [
            (EchoBag, 0x18006299383c0000_u64, 302, 0x100464991c3c0800_u64),
            (WeaponInventory, 0x004224121c366200, 176, 0x004a2450386e6600),
            (EchoTune, 0x1fef60bfff00ffff, 285, 0x1fef60ffff00ffff),
            (EchoUpgrade, 0x1c3e621c38663e1c, 159, 0x183e661c38663c18),
            (
                ResonatorAttributes,
                0x0006426666662400,
                176,
                0x0060466666662c00,
            ),
            (ResonatorForte, 0x0046660000040600, 551, 0x0046660000000600),
            // Chain tab consensus across both portraits and 1080p–2160p scales.
            (ResonatorChain, 0x00183c1800412400, 673, 0x00181c1842020400),
        ] {
            if (header ^ icon).count_ones() > 6 {
                continue;
            }
            menu = true;
            // The inventory tab bar scrolls, so its highlighted tab can sit at any height.
            let heights = if matches!(state, EchoBag | WeaponInventory) {
                130..=870
            } else {
                y..=y
            };
            if heights
                .into_iter()
                .any(|y| (self.mask(70, y, 56, 56, 8, true) ^ tab).count_ones() <= 5)
            {
                // The modal hides the menu, so seeing both is a transition.
                return if modal { Unknown } else { state };
            }
        }
        if modal && !menu { TuneResult } else { Unknown }
    }
}

pub fn classify(frame: &Frame) -> Screen {
    let (width, height) = frame.size();
    let rgb = frame.rgb8();
    let image = Image::from_rgb(width, height, &rgb);
    let mut state = image.state();
    let center = width * 500 / height;
    let upgraded = state == ScreenState::Unknown
        && width >= height
        && height >= 100
        && (image.mask(center, 325, 130, 38, 16, false) ^ 0x002231625af60000).count_ones() <= 5
        && (image.mask(center, 930, 230, 18, 16, false) ^ 0xabdf939f88bf0001).count_ones() <= 10;
    if upgraded {
        state = ScreenState::EchoUpgrade;
    }
    let bag = if state == ScreenState::EchoBag {
        EchoBag::locate(&image)
    } else {
        None
    };
    let obstructed = state == ScreenState::EchoBag
        && bag.as_ref().is_none_or(|b| {
            // Tile art can match the pointer, and nothing is read from the tile.
            b.fields()
                .filter(|&rect| rect != b.selected_tile)
                .any(|rect| crate::anchors::has_cursor(&image, rect))
        });
    Screen {
        state,
        bag,
        obstructed: obstructed || upgraded,
    }
}
