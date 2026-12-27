use crate::{
    anchors::{Rect, has_cursor},
    manifest::Manifest,
    screen::Image,
};
use image::{Rgba, RgbaImage};

pub(super) fn selected(image: &Image, manifest: &Manifest) -> Option<u32> {
    let scale = |n: usize| (n * image.height + 1080) / 2160;
    let x = image.width - scale(220);
    // Both ends of the diagonal selection line brighten in red for either
    // rarity. Compare against its flanks so a bright background can't select a row.
    let bright = |x: usize, y: usize| {
        let flank = image.row(y - scale(10))[x][0].max(image.row(y + scale(10))[x][0]);
        image.row(y)[x][0].saturating_sub(flank) >= 18
    };
    let mut hits = (scale(340)..scale(1800)).filter(|&y| {
        [90, 95, 100, 105, 110].into_iter().all(|d| {
            let d = scale(d);
            bright(x - d, y + d) && bright(x + d, y - d)
        })
    });
    let y = hits.next()?;
    if hits.any(|other| other - y > scale(6)) {
        return None;
    }
    // Match the same inner square as the RoleHeadIcon templates.
    let left = x - scale(70);
    let top = y - scale(66);
    let size = scale(124);
    if has_cursor(
        image,
        Rect {
            left,
            top,
            right: left + size,
            bottom: top + size,
        },
    ) {
        return None;
    }
    let crop = RgbaImage::from_fn(size as u32, size as u32, |i, j| {
        let [r, g, b] = image.row(top + j as usize)[left + i as usize];
        Rgba([r, g, b, 255])
    });
    manifest.portrait(&crop, None).map(|m| m.id)
}
