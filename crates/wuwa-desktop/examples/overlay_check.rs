#[cfg(not(windows))]
fn main() {
    eprintln!("Run overlay_check on a Windows desktop.");
}

#[cfg(windows)]
fn main() -> anyhow::Result<()> {
    check::run()
}

#[cfg(any(windows, test))]
fn marker_pixels(rgba: &[u8], width: usize, [x, y, w, h]: [usize; 4]) -> usize {
    rgba.chunks_exact(width * 4)
        .skip(y)
        .take(h)
        .flat_map(|row| row.as_chunks::<4>().0.iter().skip(x).take(w))
        .filter(|pixel| pixel[..3] == [255, 0, 255])
        .count()
}

#[test]
fn ignores_magenta_outside_hud() {
    let frame = [
        255, 0, 255, 255, 0, 0, 0, 255, 255, 0, 255, 255, 255, 0, 255, 255,
    ];
    assert_eq!(marker_pixels(&frame, 2, [1, 0, 1, 2]), 1);
}

#[cfg(windows)]
mod check {
    use anyhow::{Result, bail, ensure};
    use gpui_kit::{
        AppContext, AsyncApp, Context, IntoElement, ParentElement, Render, Styled, Window,
        WindowBackgroundAppearance, WindowKind, WindowOptions, div, rgb,
    };
    use std::{fs::File, io::BufWriter, process::Command, time::Duration};
    use windows::Win32::{
        Foundation::{HWND, POINT, RECT},
        Graphics::Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute},
        UI::{HiDpi::GetDpiForWindow, WindowsAndMessaging::*},
    };
    use windows_capture::{
        capture::{Context as CaptureContext, GraphicsCaptureApiHandler},
        frame::Frame,
        graphics_capture_api::InternalCaptureControl,
        settings::*,
        window::Window as Target,
    };
    use wuwakit_desktop::overlay::windows::{enable_passthrough, hwnd};

    struct Hud;
    impl Render for Hud {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div()
                .size_full()
                .flex()
                .items_center()
                .justify_center()
                .child(
                    div()
                        .w(gpui_kit::relative(0.75))
                        .h(gpui_kit::relative(0.75))
                        .bg(rgb(0xff00ff)),
                )
        }
    }

    struct Shot {
        game: RECT,
        hud: RECT,
        path: String,
    }

    impl GraphicsCaptureApiHandler for Shot {
        type Flags = Self;
        type Error = anyhow::Error;
        fn new(ctx: CaptureContext<Self>) -> Result<Self> {
            Ok(ctx.flags)
        }

        fn on_frame_arrived(
            &mut self,
            frame: &mut Frame,
            control: InternalCaptureControl,
        ) -> Result<()> {
            control.stop();
            let (width, height) = (frame.width(), frame.height());
            println!(
                "Frame {width}x{height} {:?}, WGC timestamp {} (100 ns)",
                frame.color_format(),
                frame.timestamp()?.Duration
            );
            let buffer = frame.buffer()?;
            let mut scratch = Vec::new();
            let pixels = buffer.as_nopadding_buffer(&mut scratch);
            let mut png =
                png::Encoder::new(BufWriter::new(File::create_new(&self.path)?), width, height);
            png.set_color(png::ColorType::Rgba);
            let mut writer = png.write_header()?;
            writer.write_image_data(pixels)?;
            writer.finish()?;
            println!("PNG {}", self.path);
            let (g, h) = (self.game, self.hud);
            ensure!(
                (g.right - g.left, g.bottom - g.top) == (width as i32, height as i32),
                "Frame and game bounds differ. Inspect the PNG manually."
            );
            ensure!(
                h.left >= g.left && h.right <= g.right && h.top >= g.top && h.bottom <= g.bottom,
                "Move the pointer farther inside the game"
            );
            let area = [
                (h.left - g.left) as usize,
                (h.top - g.top) as usize,
                (h.right - h.left) as usize,
                (h.bottom - h.top) as usize,
            ];
            let count = super::marker_pixels(pixels, width as usize, area);
            println!(
                "HUD [x,y,w,h] {area:?}, #ff00ff present {} ({count} pixels)",
                count > 0
            );
            Ok(())
        }

        fn on_closed(&mut self) -> Result<()> {
            bail!("Game window closed")
        }
    }

    async fn check(cx: &mut AsyncApp, path: String) -> Result<()> {
        cx.background_executor().timer(Duration::from_secs(8)).await;
        let target = Target::foreground()?;
        ensure!(
            target
                .title()?
                .trim()
                .eq_ignore_ascii_case("Wuthering Waves"),
            "Focus Wuthering Waves before the countdown ends"
        );
        let mut point = POINT::default();
        // SAFETY: point is writable for the duration of the call.
        unsafe { GetCursorPos(&mut point)? };
        let hud = cx
            .open_window(
                WindowOptions {
                    kind: WindowKind::PopUp,
                    focus: false,
                    show: false,
                    titlebar: None,
                    window_background: WindowBackgroundAppearance::Transparent,
                    ..Default::default()
                },
                |_, cx| cx.new(|_| Hud),
            )
            .await?;
        let handle = hud.update(cx, |_, window, _| {
            enable_passthrough(window)?;
            hwnd(window)
        })??;
        // Outside update: GPUI drops the resize and first draw while the app is borrowed.
        // SAFETY: the live GPUI popup is moved on its own UI thread without activation.
        unsafe {
            SetWindowPos(
                handle,
                Some(HWND_TOPMOST),
                point.x - 160,
                point.y - 100,
                320,
                200,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            )?;
        }
        cx.background_executor().timer(Duration::from_secs(6)).await;
        let rect = hud.update(cx, |_, window, _| -> Result<RECT> {
            let handle = hwnd(window)?;
            let mut rect = RECT::default();
            // SAFETY: GPUI keeps the HWND alive during update and rect is writable.
            unsafe {
                GetWindowRect(handle, &mut rect)?;
                let styles = GetWindowLongPtrW(handle, GWL_EXSTYLE) as u32;
                println!(
                    "HUD visible {}, GPUI size {:?}",
                    IsWindowVisible(handle).as_bool(),
                    window.viewport_size()
                );
                println!(
                    "HUD DPI scale {:.2}, extended styles {styles:#010x}",
                    GetDpiForWindow(handle) as f32 / 96.
                );
                for (name, flag) in [
                    ("TOPMOST", WS_EX_TOPMOST),
                    ("TOOLWINDOW", WS_EX_TOOLWINDOW),
                    ("NOREDIRECTIONBITMAP", WS_EX_NOREDIRECTIONBITMAP),
                    ("TRANSPARENT", WS_EX_TRANSPARENT),
                    ("LAYERED", WS_EX_LAYERED),
                    ("NOACTIVATE", WS_EX_NOACTIVATE),
                ] {
                    print!("{name}={} ", styles & flag.0 != 0);
                }
                println!();
            }
            Ok(rect)
        })??;
        let focused = Target::foreground()? == target;
        println!("Game foreground at capture {focused}");
        ensure!(focused, "Game lost focus");
        // In windowed mode the capture covers the visible frame, without the
        // invisible resize borders that GetWindowRect includes.
        let mut game = RECT::default();
        // SAFETY: game is writable and its exact size is passed.
        unsafe {
            DwmGetWindowAttribute(
                HWND(target.as_raw_hwnd()),
                DWMWA_EXTENDED_FRAME_BOUNDS,
                (&raw mut game).cast(),
                size_of::<RECT>() as u32,
            )?;
        }
        let shot = Shot {
            game,
            hud: rect,
            path,
        };
        let capture = std::thread::spawn(move || {
            Shot::start(Settings::new(
                target,
                CursorCaptureSettings::Default,
                DrawBorderSettings::Default,
                SecondaryWindowSettings::Default,
                MinimumUpdateIntervalSettings::Default,
                DirtyRegionSettings::Default,
                ColorFormat::Rgba8,
                shot,
            ))
            .map_err(|e| anyhow::anyhow!("{e:?}"))
        });
        for _ in 0..100 {
            if capture.is_finished() {
                return capture
                    .join()
                    .map_err(|_| anyhow::anyhow!("Capture thread panicked"))?;
            }
            cx.background_executor()
                .timer(Duration::from_millis(100))
                .await;
        }
        bail!("No completed capture in 10 seconds")
    }

    pub fn run() -> Result<()> {
        let mut args = std::env::args().skip(1);
        let mode = args.next().unwrap_or_default();
        let dx = args.next().unwrap_or_default();
        ensure!(
            matches!(mode.as_str(), "windowed" | "fullscreen")
                && matches!(dx.as_str(), "DX11" | "DX12"),
            "Usage: overlay_check <windowed|fullscreen> <DX11|DX12> (SDR only)"
        );
        let build = if cfg!(debug_assertions) {
            "debug"
        } else {
            "release"
        };
        println!("--- PLAT-02 {mode} {dx} SDR {build} ---");
        let info = Command::new("powershell.exe").args(["-NoProfile","-Command",r#"
            $ErrorActionPreference='Stop'
            $elevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
            "Elevated $elevated"
            if ($elevated) { exit 1 }
            "OS $((Get-CimInstance Win32_OperatingSystem).Version)"
            "GPU $((Get-CimInstance Win32_VideoController).Name -join ', ')"
        "#]).status()?;
        ensure!(
            info.success(),
            "Use a normal PowerShell session and check system information"
        );
        std::fs::create_dir_all("target")?;
        let path = format!(
            "target/overlay-{mode}-{}.png",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_secs()
        );
        println!(
            "8 seconds to focus the game and hover a safe button. Click through magenta within 6 seconds."
        );
        gpui_kit::application().run(move |cx| {
            cx.spawn(async move |cx| {
                if let Err(error) = check(cx,path).await {
                    eprintln!("Check failed: {error:#}");
                    std::process::exit(1);
                }
                println!("Record HUD visible, click reached game, focus retained, PNG shows game without HUD.");
                cx.update(|app| app.quit());
            }).detach();
        });
        Ok(())
    }
}
