//! Shared by the scanner and the ingestion CLI.

use image::RgbaImage;

pub const HASH_ALGORITHM: &str = "dct";
pub const HASH_VERSION: u32 = 1;

// round(2^14 * cos(i * pi / 64)). Reflect the first quadrant to avoid platform libm.
const COS: [i64; 33] = [
    16384, 16364, 16305, 16207, 16069, 15893, 15679, 15426, 15137, 14811, 14449, 14053, 13623,
    13160, 12665, 12140, 11585, 11003, 10394, 9760, 9102, 8423, 7723, 7005, 6270, 5520, 4756, 3981,
    3196, 2404, 1606, 804, 0,
];

fn dct(samples: &[i64; 32]) -> [i64; 8] {
    std::array::from_fn(|k| {
        samples
            .iter()
            .enumerate()
            .map(|(i, value)| {
                let phase = ((2 * i + 1) * k) % 128;
                let angle = phase.min(128 - phase);
                value
                    * if angle <= 32 {
                        COS[angle]
                    } else {
                        -COS[64 - angle]
                    }
            })
            .sum()
    })
}

/// Hash the whole nonempty icon, including transparent margins. Composite sRGB
/// over black and box-average into 32×32 integer bins, repeating subpixel bins.
/// Pack the top-left 8×8 DCT-II block in row order, DC first (most significant).
/// A bit is set only above the median of the 63 non-DC coefficients.
pub fn icon_hash(icon: &RgbaImage) -> u64 {
    let (width, height) = icon.dimensions();
    assert!(width > 0 && height > 0);
    let bin = |i: usize, size: u32| {
        let start = i as u64 * u64::from(size) / 32;
        let end = (i as u64 + 1) * u64::from(size) / 32;
        start as u32..end.max(start + 1) as u32
    };
    let rows: [_; 32] = std::array::from_fn(|y| {
        dct(&std::array::from_fn(|x| {
            let mut sum = 0_u64;
            let mut count = 0;
            for j in bin(y, height) {
                for i in bin(x, width) {
                    let [r, g, b, a] = icon.get_pixel(i, j).0.map(u64::from);
                    sum += (299 * r + 587 * g + 114 * b) * a;
                    count += 1;
                }
            }
            (sum / (count * 255_000)) as i64
        }))
    });
    let mut block = [0; 64];
    for x in 0..8 {
        for (y, value) in dct(&rows.map(|row| row[x])).into_iter().enumerate() {
            block[y * 8 + x] = value;
        }
    }
    let mut sorted = block;
    let median = *sorted[1..].select_nth_unstable(31).1;
    block
        .into_iter()
        .fold(0, |bits, c| (bits << 1) | u64::from(c > median))
}
