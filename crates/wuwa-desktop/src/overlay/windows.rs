use anyhow::{Result, bail, ensure};
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use windows::Win32::{
    Foundation::{COLORREF, HWND},
    UI::WindowsAndMessaging::*,
};

pub fn hwnd(window: &gpui_kit::Window) -> Result<HWND> {
    let RawWindowHandle::Win32(handle) = HasWindowHandle::window_handle(window)?.as_raw() else {
        bail!("Expected a Win32 HUD");
    };
    Ok(HWND(handle.hwnd.get() as _))
}

pub fn enable_passthrough(window: &gpui_kit::Window) -> Result<()> {
    let hud = hwnd(window)?;
    let required = WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOACTIVATE;
    // SAFETY: GPUI owns this live window on the calling UI thread. Only its extended styles and opacity change.
    unsafe {
        let styles = GetWindowLongPtrW(hud, GWL_EXSTYLE);
        ensure!(styles != 0, "Missing GPUI popup styles");
        SetWindowLongPtrW(hud, GWL_EXSTYLE, styles | required.0 as isize);
        // A layered window stays invisible until its opacity is set.
        // https://learn.microsoft.com/en-us/windows/win32/winmsg/window-features#layered-windows
        SetLayeredWindowAttributes(hud, COLORREF(0), 255, LWA_ALPHA)?;
        SetWindowPos(
            hud,
            None,
            0,
            0,
            0,
            0,
            SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER,
        )?;
        ensure!(
            GetWindowLongPtrW(hud, GWL_EXSTYLE) as u32 & required.0 == required.0,
            "Windows rejected HUD styles"
        );
    }
    Ok(())
}
