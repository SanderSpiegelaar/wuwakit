//! VIS-06 owner check. Run from the repository root in normal PowerShell with HDR off.
//!
//! 1. Start the game in DX11 windowed mode. Run
//!    `cargo run -p wuwakit-vision --release --example capture_check`.
//!    Enter the game window number and return to the game. Keep it visible for 5 seconds.
//! 2. Resize in windowed mode. Expect Resized and a PNG at the new dimensions.
//!    Minimize, restore, then close. Expect Suspended(Minimized), Resumed, a fresh PNG,
//!    and Suspended(Closed) with a clean exit.
//! 3. Run `Get-ChildItem target/capture-*/*.png`. Inspect the printed run folder.
//!    Both initial and focused images should show the game alone in correct colors,
//!    without row skew or cropping. Record the printed OS build, mode, DX version and result.
//! 4. Repeat for DX11 fullscreen, DX12 windowed and DX12 fullscreen, skipping resize in fullscreen.

#[cfg(not(windows))]
fn main() {
    eprintln!("Run capture_check on a Windows desktop.");
}

#[cfg(windows)]
fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    use std::{
        fs, io,
        process::Command,
        thread,
        time::{Duration, Instant, SystemTime},
    };
    use wuwakit_vision::capture::{Capture, Event, Suspension, list_windows};

    let os = Command::new("cmd.exe").args(["/d", "/c", "ver"]).output()?;
    if !os.status.success() {
        return Err("Cannot read Windows build".into());
    }
    println!("VIS-06 SDR {}", String::from_utf8_lossy(&os.stdout).trim());
    let windows = list_windows()?;
    for (index, window) in windows.iter().enumerate() {
        println!("{}  {}", index + 1, window.title);
    }
    println!("Enter the game window number, then return to the game.");
    let mut line = String::new();
    io::stdin().read_line(&mut line)?;
    let selection = line
        .trim()
        .parse::<usize>()?
        .checked_sub(1)
        .ok_or("Invalid selection")?;
    let window = windows.get(selection).ok_or("Invalid selection")?;
    let mut capture = Capture::start(window)?;
    let dir = format!(
        "target/capture-{}",
        SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)?
            .as_millis()
    );
    fs::create_dir_all(&dir)?;
    let mut count = 0;
    let mut save = true;
    let mut focused = Some(Instant::now() + Duration::from_secs(5));
    loop {
        match capture.poll() {
            Event::Frame(frame) => {
                if focused.is_some_and(|deadline| Instant::now() >= deadline) {
                    save = true;
                    focused = None;
                }
                if save {
                    count += 1;
                    let path = format!("{dir}/{count}.png");
                    let (width, height) = frame.size();
                    image::save_buffer(
                        &path,
                        &frame.rgb8(),
                        width.try_into()?,
                        height.try_into()?,
                        image::ColorType::Rgb8,
                    )?;
                    println!("{width}x{height} saved {path}");
                    save = false;
                }
            }
            Event::NoNewFrame => {}
            event => {
                println!("{event:?}");
                match event {
                    Event::Suspended(Suspension::Closed) => break,
                    Event::Suspended(Suspension::Minimized) => {}
                    Event::Suspended(reason) => {
                        return Err(format!("Capture ended: {reason:?}").into());
                    }
                    _ => save = true,
                }
            }
        }
        thread::sleep(Duration::from_millis(30));
    }
    capture.stop()
}
