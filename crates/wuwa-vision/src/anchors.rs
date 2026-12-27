use crate::screen::Image;

/// Half-open bounds in source pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub left: usize,
    pub top: usize,
    pub right: usize,
    pub bottom: usize,
}

#[derive(Debug)]
pub struct EchoBag {
    pub name: Rect,
    pub level: Rect,
    pub sonata: Rect,
    pub cost: Rect,
    pub discard: Rect,
    pub lock: Rect,
    pub rarity: Rect,
    pub stats: Vec<Rect>,
    pub owner: Rect,
    pub selected_tile: Rect,
}

// The rarity ribbon ends in a long bright-to-dark horizontal edge.
// Both endpoints and its baseline are measured, including on scrolled Bags.
pub(crate) fn ribbon(image: &Image) -> Option<(usize, usize, usize)> {
    let h = image.height;
    let search_left = image.width - h * 3 / 4;
    for y in (h / 3..h * 45 / 100).rev() {
        let mut start = search_left;
        for x in search_left..image.width {
            let [r, g, b] = image.row(y)[x];
            if r.max(g).max(b) < 140 || image.row(y + 1)[x][0] > 110 {
                let width = x - start;
                if (h * 45 / 100..h * 55 / 100).contains(&width) {
                    return Some((start, y + 1, width));
                }
                start = x + 1;
            }
        }
    }
    None
}

fn selected_tile(image: &Image, width: usize, right: usize) -> Option<Rect> {
    let gold = |[r, g, b]: [u8; 3]| r > 210 && g > 200 && r.saturating_sub(b) > 40;
    let side = width * 265 / 1000;
    let margin = width / 64;
    let mut longest = width / 6;
    let mut tile = None;
    // Ignore short runs on badges and art. The opposite border must be gold too.
    let step = (width / 200).max(1);
    let grid_top = image.height / 9;
    for x in (width / 4..right - side - margin).step_by((width / 500).max(1)) {
        let mut start = grid_top;
        for y in (grid_top..image.height * 86 / 100).step_by(step) {
            if gold(image.row(y)[x]) {
                continue;
            }
            if y - start > longest
                && image.row((start + y) / 2)[x + side - margin..x + side + margin]
                    .iter()
                    .copied()
                    .any(gold)
            {
                longest = y - start;
                tile = Some(Rect {
                    left: x - margin,
                    top: start.saturating_sub(margin),
                    right: x + side + margin,
                    bottom: y + margin,
                });
            }
            start = y + step;
        }
    }
    tile
}

// The cream game cursor has two bright wings separated by a dark notch.
// Match its tint as well as its shape to exclude white text and gold borders.
pub(crate) fn has_cursor(image: &Image, rect: Rect) -> bool {
    let d = (image.height / 270).max(1);
    let cream = |[r, g, b]: [u8; 3]| {
        r > 213
            && (5..=11).contains(&r.saturating_sub(g))
            && (8..=21).contains(&g.saturating_sub(b))
    };
    for y in rect.top.max(d)..rect.bottom.min(image.height - d) {
        let row = image.row(y);
        for x in rect.left.max(d)..rect.right.min(image.width - d) {
            if cream(row[x])
                && cream(row[x + d])
                && cream(image.row(y + d)[x])
                && !cream(image.row(y + d)[x + d])
                && cream(row[x + d / 2])
                && cream(image.row(y + d / 2)[x])
                && image.row(y - d)[x - d][0] > 235
            {
                return true;
            }
        }
    }
    false
}

impl EchoBag {
    pub fn fields(&self) -> impl Iterator<Item = Rect> + '_ {
        [
            self.name,
            self.level,
            self.sonata,
            self.cost,
            self.discard,
            self.lock,
            self.rarity,
            self.owner,
            self.selected_tile,
        ]
        .into_iter()
        .chain(self.stats.iter().copied())
    }

    pub(crate) fn locate(image: &Image) -> Option<Self> {
        let (left, baseline, width) = ribbon(image)?;
        // Layout units are thousandths of the detected panel width.
        let scale = |n: usize| n * width / 1000;
        if left < width || baseline < scale(560) || baseline + scale(890) > image.height {
            return None;
        }
        let above = |x, top, end, bottom| Rect {
            left: left + scale(x),
            top: baseline - scale(top),
            right: left + scale(end),
            bottom: baseline - scale(bottom),
        };
        let bright = |rect: Rect, threshold| {
            (rect.top..rect.bottom).any(|y| {
                image.row(y)[rect.left..rect.right]
                    .iter()
                    .any(|p| p[0] > threshold)
            })
        };
        // The emblem moves by one digit after level 9.
        let split = if bright(above(110, 410, 120, 368), 135) {
            145
        } else {
            114
        };
        let mut bag = Self {
            name: above(26, 560, 997, 473),
            level: above(34, 422, split, 357),
            sonata: above(split, 422, split + 70, 357),
            cost: above(32, 330, 260, 259),
            discard: above(35, 148, 128, 50),
            lock: above(252, 148, 347, 50),
            rarity: above(0, 35, 1000, 0),
            stats: Vec::new(),
            owner: Rect {
                left,
                top: baseline + scale(803),
                right: left + width,
                bottom: baseline + scale(890),
            },
            selected_tile: selected_tile(image, width, left)?,
        };
        // Only a value starts a row. A second label baseline extends that
        // row. Echo Skill has no value and may be clipped by the owner strip.
        let mut y = baseline + scale(48);
        let value = |y: usize| {
            image.row(y)[left + scale(820)..left + scale(988)]
                .iter()
                .any(|p| p[0] > 225)
        };
        while y < bag.owner.top && !value(y) {
            y += 1;
        }
        while y < bag.owner.top && bag.stats.len() < 7 {
            let start = y;
            while y < bag.owner.top && value(y) {
                y += 1;
            }
            if !(scale(25)..=scale(50)).contains(&(y - start)) {
                return None;
            }
            let mut row = Rect {
                left,
                top: start - scale(18),
                right: left + width,
                bottom: y + scale(18),
            };
            if row.bottom + scale(45) > bag.owner.top {
                return None;
            }
            if bright(
                Rect {
                    left: left + scale(110),
                    right: left + scale(690),
                    top: row.bottom,
                    bottom: row.bottom + scale(25),
                },
                220,
            ) {
                row.bottom += scale(63);
            }
            if !bright(
                Rect {
                    left: left + scale(110),
                    right: left + scale(770),
                    ..row
                },
                220,
            ) {
                return None;
            }
            bag.stats.push(row);
            y = row.bottom;
            while y < bag.owner.top && !value(y) {
                y += 1;
            }
            if y > row.bottom + scale(36) {
                break;
            }
        }
        // A missing final value is not proof of an empty substat area.
        let end = bag.stats.last()?.bottom;
        if end + scale(85) < bag.owner.top
            && !bright(
                Rect {
                    left: left + scale(40),
                    right: left + scale(265),
                    top: end + scale(66),
                    bottom: end + scale(86),
                },
                220,
            )
        {
            return None;
        }
        if bag.stats.len() < 2
            || bag.stats[0].top > baseline + scale(65)
            || y < bag.owner.top
            || !bright(bag.name, 210)
            || !bright(bag.cost, 210)
            || !bright(bag.level, 135)
            || !bright(bag.lock, 205)
            || !bright(bag.discard, 205)
            || !bright(bag.sonata, 180)
        {
            return None;
        }
        Some(bag)
    }
}
