//! English PP-OCRv5 mobile FP32 recognition of a single anchored line.
use crate::{anchors::Rect, model_store::verified_bytes};
use image::{GenericImageView, Rgb, imageops};
use ort::{
    session::{Session, builder::AutoDevicePolicy},
    value::TensorRef,
};
use std::{error::Error, path::Path};

pub const OCR_NAME: &str = "en_PP-OCRv5_mobile_rec_onnx";

const HEIGHT: u32 = 48;
const CLASSES: usize = 438;

#[derive(Debug, Default)]
pub struct Line {
    pub text: String,
    /// Winning CTC score at the first step of each emitted character, in text.chars() order.
    pub confidence: Vec<f32>,
}

pub struct Ocr {
    session: Session,
    input: Vec<f32>,
    line: Line,
}

impl Ocr {
    /// Verify the actual bytes passed to ONNX Runtime. Never accesses the network.
    pub fn load(path: &Path, sha256: &str) -> Result<Self, Box<dyn Error>> {
        let model = verified_bytes(path, sha256)?;
        let env = ort::init().build()?;
        let session = Session::builder(&env)?
            .with_auto_device(AutoDevicePolicy::PreferCPU)?
            .with_intra_threads(4)?
            .commit_from_memory(&model)?;
        Ok(Self {
            session,
            input: Vec::new(),
            line: Line::default(),
        })
    }

    /// Half-open bounds on the normalized RGB frame. Output is reused on the next call.
    pub fn read(
        &mut self,
        frame: &impl GenericImageView<Pixel = Rgb<u8>>,
        rect: Rect,
    ) -> Result<&Line, Box<dyn Error>> {
        let Rect {
            left,
            top,
            right,
            bottom,
        } = rect;
        if left >= right
            || top >= bottom
            || right > frame.width() as usize
            || bottom > frame.height() as usize
        {
            return Err("invalid OCR bounds".into());
        }
        let crop = frame.view(
            left as u32,
            top as u32,
            (right - left) as u32,
            (bottom - top) as u32,
        );
        let width =
            (u64::from(crop.width()) * u64::from(HEIGHT)).div_ceil(u64::from(crop.height()));
        // Maximum dynamic width in the export's inference.yml.
        if width > 3200 {
            return Err("OCR line too wide".into());
        }
        let rgb = imageops::resize(&*crop, width as u32, HEIGHT, imageops::FilterType::Triangle);
        self.input.clear();
        for channel in [2, 1, 0] {
            self.input
                .extend(rgb.pixels().map(|p| f32::from(p[channel]) / 127.5 - 1.0));
        }
        let input = TensorRef::from_array_view((
            [1, 3, HEIGHT as usize, width as usize],
            self.input.as_slice(),
        ))?;
        let outputs = self.session.run(ort::inputs![input])?;
        let (shape, scores) = outputs[0].try_extract_tensor::<f32>()?;
        if !matches!(&shape[..], [1, _, 438]) {
            return Err("unexpected English PP-OCRv5 output shape".into());
        }
        self.line.decode(scores);
        Ok(&self.line)
    }
}

impl Line {
    fn decode(&mut self, scores: &[f32]) {
        self.text.clear();
        self.confidence.clear();
        let mut previous = 0;
        // PaddlePaddle en_PP-OCRv5_mobile_rec_onnx, inference.yml at 3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b.
        // Apache-2.0 (english-v5.LICENSE). Joined dictionary entries, then append CTC space.
        let dictionary = include_str!("english-v5.txt").trim_end();
        for step in scores.as_chunks::<CLASSES>().0 {
            let (id, &score) = step
                .iter()
                .enumerate()
                .max_by(|a, b| a.1.total_cmp(b.1))
                .unwrap();
            if id != 0 && id != previous {
                self.text
                    .push(dictionary.chars().chain([' ']).nth(id - 1).unwrap());
                self.confidence.push(score);
            }
            previous = id;
        }
    }
}

#[test]
fn collapse_repeats_before_removing_blanks() {
    let mut scores = Vec::new();
    for (id, score) in [
        (1, 0.9),
        (1, 0.8),
        (0, 1.0),
        (1, 0.7),
        (437, 0.6),
        (436, 0.5),
    ] {
        let mut step = [0.; CLASSES];
        step[id] = score;
        scores.extend(step);
    }
    let mut line = Line::default();
    line.decode(&scores);
    assert_eq!(line.text, "00 ☺");
    assert_eq!(line.confidence, [0.9, 0.7, 0.6, 0.5]);
}
