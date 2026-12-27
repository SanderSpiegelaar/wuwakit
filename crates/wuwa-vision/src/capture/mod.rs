//! Poll regularly even on a static screen. A minimized window can stop sending frames.
use crate::frame::Frame;

#[cfg(windows)]
mod wgc;
#[cfg(windows)]
pub use wgc::{Capture, Window, list_windows};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Suspension {
    Minimized,
    Closed,
    PermissionLost,
    CaptureFailed,
}

#[derive(Debug)]
pub enum Event {
    NoNewFrame,
    Frame(Frame),
    Resized { width: usize, height: usize },
    Suspended(Suspension),
    Resumed,
}

#[cfg(any(windows, test))]
#[derive(Default)]
struct Latest {
    frame: Option<Frame>,
    size: Option<(usize, usize)>,
    suspended: Option<Suspension>,
}

#[cfg(any(windows, test))]
impl Latest {
    fn mapped(
        &mut self,
        width: usize,
        height: usize,
        stride: usize,
        pixels: &[u8],
    ) -> Result<(), &'static str> {
        use crate::frame::{ColorEncoding, PixelFormat};
        self.frame = Some(Frame::new(
            width,
            height,
            stride,
            PixelFormat::Bgra8,
            ColorEncoding::Srgb,
            std::time::Instant::now(),
            pixels.to_vec(),
        )?);
        Ok(())
    }

    fn poll(&mut self, reason: Option<Suspension>) -> Event {
        if let Some(reason) = reason {
            self.frame = None;
            if self.suspended.replace(reason) != Some(reason) {
                return Event::Suspended(reason);
            }
            return Event::NoNewFrame;
        }
        let Some(frame) = &self.frame else {
            return Event::NoNewFrame;
        };
        if self.suspended.take().is_some() {
            return Event::Resumed;
        }
        let (width, height) = frame.size();
        if self
            .size
            .replace(frame.size())
            .is_some_and(|old| old != frame.size())
        {
            return Event::Resized { width, height };
        }
        Event::Frame(self.frame.take().unwrap())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_latest_frame_survives_with_pitch_and_channel_order() {
        let mut latest = Latest::default();
        latest.mapped(2, 1, 8, &[0; 8]).unwrap();
        latest
            .mapped(
                1,
                2,
                8,
                &[3, 2, 1, 255, 9, 9, 9, 9, 6, 5, 4, 255, 9, 9, 9, 9],
            )
            .unwrap();
        let Event::Frame(frame) = latest.poll(None) else {
            panic!("missing newest frame")
        };
        assert_eq!(frame.stride(), 8);
        assert_eq!(&*frame.rgb8(), &[1, 2, 3, 4, 5, 6]);
        assert!(matches!(latest.poll(None), Event::NoNewFrame));
        assert!(latest.mapped(2, 1, 4, &[0; 4]).is_err());
    }

    #[test]
    fn resume_requires_fresh_pixels_and_resize_precedes_delivery() {
        let mut latest = Latest::default();
        latest.mapped(1, 1, 4, &[0; 4]).unwrap();
        assert!(matches!(latest.poll(None), Event::Frame(_)));
        latest.mapped(1, 1, 4, &[1; 4]).unwrap();
        let minimized = Some(Suspension::Minimized);
        assert!(matches!(
            latest.poll(minimized),
            Event::Suspended(Suspension::Minimized)
        ));
        assert!(matches!(latest.poll(minimized), Event::NoNewFrame));
        assert!(matches!(latest.poll(None), Event::NoNewFrame));
        latest.mapped(2, 1, 8, &[2; 8]).unwrap();
        assert!(matches!(latest.poll(None), Event::Resumed));
        assert!(matches!(
            latest.poll(None),
            Event::Resized {
                width: 2,
                height: 1
            }
        ));
        assert!(matches!(latest.poll(None), Event::Frame(_)));
    }

    #[test]
    fn loss_discards_unread_pixels() {
        for reason in [
            Suspension::Closed,
            Suspension::PermissionLost,
            Suspension::CaptureFailed,
        ] {
            let mut latest = Latest::default();
            latest.mapped(1, 1, 4, &[0; 4]).unwrap();
            assert!(matches!(latest.poll(Some(reason)), Event::Suspended(r) if r == reason));
            assert!(matches!(latest.poll(Some(reason)), Event::NoNewFrame));
        }
    }
}
