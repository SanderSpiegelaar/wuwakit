use windows::Win32::{
    Foundation::{E_ACCESSDENIED, HWND},
    UI::WindowsAndMessaging::{IsIconic, IsWindow},
};
use windows_capture::{
    capture::{CaptureControl, Context, GraphicsCaptureApiError, GraphicsCaptureApiHandler},
    frame,
    graphics_capture_api::{Error, InternalCaptureControl},
    settings::{
        ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
        MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
    },
    window,
};

use super::{Event, Latest, Suspension};

pub struct Window {
    pub title: String,
    handle: window::Window,
}

pub fn list_windows() -> Result<Vec<Window>, window::Error> {
    // Window::process_name requests PROCESS_VM_READ. Only query window titles.
    Ok(window::Window::enumerate()?
        .into_iter()
        .filter_map(|handle| {
            let title = handle.title().ok()?;
            (!title.trim().is_empty()).then_some(Window { title, handle })
        })
        .collect())
}

struct Handler {
    window: window::Window,
    latest: Latest,
    ended: Option<Suspension>,
}

impl Handler {
    fn status(&self) -> Option<Suspension> {
        let hwnd = HWND(self.window.as_raw_hwnd());
        // SAFETY: Both queries accept a stale HWND and never dereference it in Rust.
        unsafe {
            if !IsWindow(Some(hwnd)).as_bool() {
                return Some(Suspension::Closed);
            }
            self.ended
                .or_else(|| IsIconic(hwnd).as_bool().then_some(Suspension::Minimized))
        }
    }
}

type Failure = Box<dyn std::error::Error + Send + Sync>;

impl GraphicsCaptureApiHandler for Handler {
    type Flags = window::Window;
    type Error = Failure;

    fn new(ctx: Context<Self::Flags>) -> Result<Self, Failure> {
        Ok(Self {
            window: ctx.flags,
            latest: Latest::default(),
            ended: None,
        })
    }

    fn on_frame_arrived(
        &mut self,
        frame: &mut frame::Frame,
        _: InternalCaptureControl,
    ) -> Result<(), Failure> {
        if self.status().is_some() {
            self.latest.frame = None;
            return Ok(());
        }
        let mut buffer = frame.buffer().inspect_err(|error| {
            self.ended = Some(match error {
                frame::Error::WindowsError(e)
                | frame::Error::DirectXError(windows_capture::d3d11::Error::WindowsError(e))
                    if e.code() == E_ACCESSDENIED =>
                {
                    Suspension::PermissionLost
                }
                _ => Suspension::CaptureFailed,
            });
        })?;
        self.latest.mapped(
            buffer.width() as usize,
            buffer.height() as usize,
            buffer.row_pitch() as usize,
            buffer.as_raw_buffer(),
        )?;
        Ok(())
    }

    fn on_closed(&mut self) -> Result<(), Failure> {
        // WGC ended access. A destroyed HWND takes precedence in status().
        self.ended = Some(Suspension::PermissionLost);
        Ok(())
    }
}

pub struct Capture(Option<CaptureControl<Handler, Failure>>);

impl Capture {
    pub fn start(window: &Window) -> Result<Self, Failure> {
        let start = |cursor| {
            Handler::start_free_threaded(Settings::new(
                window.handle,
                cursor,
                DrawBorderSettings::Default,
                SecondaryWindowSettings::Default,
                MinimumUpdateIntervalSettings::Default,
                DirtyRegionSettings::Default,
                ColorFormat::Bgra8,
                window.handle,
            ))
        };
        let control = match start(CursorCaptureSettings::WithoutCursor) {
            Err(GraphicsCaptureApiError::GraphicsCaptureApiError(
                Error::CursorConfigUnsupported,
            )) => start(CursorCaptureSettings::Default)?,
            result => result?,
        };
        Ok(Self(Some(control)))
    }

    /// Events are edge-triggered. Only minimization can resume on this session.
    pub fn poll(&mut self) -> Event {
        let control = self.0.as_ref().unwrap();
        let callback = control.callback();
        let mut handler = callback.lock();
        let reason = handler
            .status()
            .or_else(|| control.is_finished().then_some(Suspension::CaptureFailed));
        handler.latest.poll(reason)
    }

    pub fn stop(mut self) -> Result<(), Failure> {
        self.0.take().unwrap().stop()?;
        Ok(())
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        if let Some(control) = self.0.take() {
            let _ = control.stop();
        }
    }
}
