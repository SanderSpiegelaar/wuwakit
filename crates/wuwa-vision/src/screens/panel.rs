use crate::{anchors::Rect, icons::Owner, ocr::Ocr};
use image::{ImageBuffer, Rgb, RgbImage};
use std::error::Error;

type Pixels<'a> = ImageBuffer<Rgb<u8>, &'a [u8]>;

pub(super) fn unique<T>(mut matches: impl Iterator<Item = T>) -> Option<T> {
    let first = matches.next()?;
    matches.next().is_none().then_some(first)
}

pub(super) fn owner(reading: Option<Owner>, image: &Pixels<'_>, r: Rect) -> Option<Option<u32>> {
    match reading {
        Some(Owner::Equipped(m)) => Some(Some(m.id)),
        Some(Owner::Unequipped) => {
            // A blank portrait alone cannot clear an owner if the caption is still visible.
            let scale = |n: usize| (n * (r.right - r.left) + 547) / 1095;
            let blank = (r.top..r.bottom).all(|y| {
                (r.left + scale(110)..r.left + scale(340)).all(|x| {
                    let [red, green, blue] = image.get_pixel(x as u32, y as u32).0;
                    (100..170).contains(&red) && green > red && blue > green
                })
            });
            blank.then_some(None)
        }
        None => None,
    }
}

pub(super) fn title(
    ocr: &mut Ocr,
    image: &Pixels<'_>,
    ribbon: Rect,
    r: Rect,
) -> Result<Option<(u8, String)>, Box<dyn Error>> {
    let width = ribbon.right - ribbon.left;
    let scale = |n: usize| (n * width + 547) / 1095;
    let mut gold = 0;
    let mut purple = 0;
    // The bright band moves horizontally during the ribbon animation.
    for x in ribbon.left..ribbon.right {
        let [r, g, b] = image
            .get_pixel(x as u32, (ribbon.bottom - scale(5)) as u32)
            .0;
        if r > 220 && g > 210 && b < 195 {
            gold += 1
        }
        if r > 200 && g < 190 && b > 225 {
            purple += 1
        }
    }
    let rarity = if gold > width / 2 {
        5
    } else if purple > width / 2 {
        4
    } else {
        return Ok(None);
    };
    // Remove art behind the name, then stop after a gap wider than a word space.
    let mask = RgbImage::from_fn(
        (r.right - r.left) as u32,
        (r.bottom - r.top) as u32,
        |x, y| {
            let [red, g, b] = image.get_pixel(r.left as u32 + x, r.top as u32 + y).0;
            let ink = if rarity == 5 {
                red > 230 && g > 215 && (131..184).contains(&b)
            } else {
                red > 150 && b > 210 && g < 145
            };
            Rgb([if ink { 245 } else { 20 }; 3])
        },
    );
    let mut first = None;
    let mut last = 0;
    for x in 0..mask.width() as usize {
        if x - last > scale(52) {
            break;
        }
        if (0..mask.height()).any(|y| mask.get_pixel(x as u32, y)[0] > 220) {
            first.get_or_insert(x);
            last = x;
        }
    }
    let Some(first) = first else { return Ok(None) };
    let bounds = Rect {
        left: first.saturating_sub(scale(22)),
        right: (last + scale(22)).min(mask.width() as usize),
        top: 0,
        bottom: mask.height() as usize,
    };
    Ok(Some((rarity, ocr.read(&mask, bounds)?.text.clone())))
}
