#![cfg(not(target_arch = "wasm32"))]

use std::{path::Path, time::Instant};
use wuwakit_vision::{anchors::Rect, ocr::Ocr};

#[test]
#[ignore = "requires OCR_MODEL and the VIS-05 Git LFS stills"]
fn reads_vis05_rows() -> Result<(), Box<dyn std::error::Error>> {
    let mut ocr = Ocr::load(
        Path::new(&std::env::var("OCR_MODEL")?),
        "b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f",
    )?;
    let mut rows = include_str!("../../../docs/desktop/ocr-rows.csv")
        .lines()
        .skip(1)
        .map(|row| row.splitn(7, ',').collect::<Vec<_>>())
        .collect::<Vec<_>>();
    rows.sort_by_key(|row| row[0]);
    let mut times = Vec::new();
    for group in rows.chunk_by(|a, b| a[0] == b[0]) {
        let path = format!(
            "../../fixtures/golden/3840x2160_16x9_sdr/{}.png",
            group[0][0]
        );
        let frame = image::open(path)?.into_rgb8();
        for row in group {
            let rect = Rect {
                left: row[2].parse()?,
                top: row[3].parse()?,
                right: row[4].parse()?,
                bottom: row[5].parse()?,
            };
            if times.is_empty() {
                ocr.read(&frame, rect)?;
            }
            let start = Instant::now();
            let line = ocr.read(&frame, rect)?;
            times.push(start.elapsed());
            assert_eq!(line.text, row[6], "{row:?}");
            assert_eq!(line.text.chars().count(), line.confidence.len());
            assert!(line.confidence.iter().all(|c| (0.0..=1.0).contains(c)));
        }
    }
    assert_eq!(times.len(), 107);
    times.sort();
    println!(
        "107/107 exact, CPU crop through decode p50 {:?}, p95 {:?}",
        times[times.len() / 2],
        times[(times.len() * 95).div_ceil(100) - 1]
    );
    Ok(())
}
