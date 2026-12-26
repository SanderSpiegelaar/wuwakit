use std::{borrow::Cow, time::Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PixelFormat {
    Rgb8,
    Rgba8,
    Bgra8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColorEncoding {
    Srgb,
}

#[derive(Debug)]
pub struct Frame {
    width: usize,
    height: usize,
    stride: usize,
    format: PixelFormat,
    encoding: ColorEncoding,
    timestamp: Instant,
    pixels: Vec<u8>,
}

impl Frame {
    /// Stride includes padding in bytes, including on the last row.
    pub fn new(
        width: usize,
        height: usize,
        stride: usize,
        format: PixelFormat,
        encoding: ColorEncoding,
        timestamp: Instant,
        pixels: Vec<u8>,
    ) -> Result<Self, &'static str> {
        let channels = match format {
            PixelFormat::Rgb8 => 3,
            PixelFormat::Rgba8 | PixelFormat::Bgra8 => 4,
        };
        if width == 0 || height == 0 || width > stride / channels {
            return Err("invalid frame dimensions or stride");
        }
        if stride.checked_mul(height) != Some(pixels.len()) {
            return Err("frame length does not match stride and height");
        }
        Ok(Self {
            width,
            height,
            stride,
            format,
            encoding,
            timestamp,
            pixels,
        })
    }

    pub fn size(&self) -> (usize, usize) {
        (self.width, self.height)
    }
    pub fn stride(&self) -> usize {
        self.stride
    }
    pub fn format(&self) -> PixelFormat {
        self.format
    }
    pub fn encoding(&self) -> ColorEncoding {
        self.encoding
    }
    pub fn timestamp(&self) -> Instant {
        self.timestamp
    }
    pub fn pixels(&self) -> &[u8] {
        &self.pixels
    }

    /// Packed sRGB pixels in row order. Native packed RGB needs no copy.
    pub fn rgb8(&self) -> Cow<'_, [u8]> {
        let row_len = self.width * 3;
        if self.format == PixelFormat::Rgb8 && self.stride == row_len {
            return Cow::Borrowed(&self.pixels);
        }
        let mut rgb = Vec::with_capacity(row_len * self.height);
        for row in self.pixels.chunks_exact(self.stride) {
            if self.format == PixelFormat::Rgb8 {
                rgb.extend_from_slice(&row[..row_len]);
                continue;
            }
            for pixel in &row.as_chunks::<4>().0[..self.width] {
                if self.format == PixelFormat::Bgra8 {
                    rgb.extend_from_slice(&[pixel[2], pixel[1], pixel[0]]);
                } else {
                    rgb.extend_from_slice(&pixel[..3]);
                }
            }
        }
        Cow::Owned(rgb)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn padded_rows_drop_alpha_and_padding() {
        for (format, pixels) in [
            (
                PixelFormat::Bgra8,
                vec![3, 2, 1, 255, 9, 9, 9, 9, 6, 5, 4, 0, 9, 9, 9, 9],
            ),
            (
                PixelFormat::Rgb8,
                vec![1, 2, 3, 9, 9, 9, 9, 9, 4, 5, 6, 9, 9, 9, 9, 9],
            ),
        ] {
            let frame =
                Frame::new(1, 2, 8, format, ColorEncoding::Srgb, Instant::now(), pixels).unwrap();
            assert_eq!(frame.rgb8().as_ref(), [1, 2, 3, 4, 5, 6]);
        }
    }

    #[test]
    fn rejects_invalid_layouts() {
        for (width, height, stride, len) in [
            (1, 2, 3, 5),
            (1, 2, 3, 7),
            (2, 1, 5, 5),
            (usize::MAX, 1, 3, 3),
            (1, 2, usize::MAX / 2 + 1, 0),
            (0, 1, 0, 0),
            (1, 0, 3, 0),
        ] {
            assert!(
                Frame::new(
                    width,
                    height,
                    stride,
                    PixelFormat::Rgb8,
                    ColorEncoding::Srgb,
                    Instant::now(),
                    vec![0; len]
                )
                .is_err()
            );
        }
    }
}
