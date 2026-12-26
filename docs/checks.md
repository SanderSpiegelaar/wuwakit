# Platform checks

## PLAT-02 · Windows overlay and capture

| Graphics mode | OS build | GPU | DX | SDR/HDR | Build | Elevated | DPI | Styles | Frame and marker count | Draw / click / focus / PNG | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Borderless | | | | | | | | | | | not run |
| Fullscreen | | | | | | | | | | | not run |

Use the local Windows 10 or 11 desktop. Install Git, Rustup and Visual Studio Build Tools with **Desktop development with C++** and a Windows SDK. Only installation may require administrator approval.

```powershell
winget install -e --id Git.Git
winget install -e --id Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install -e --id Rustlang.Rustup
```

Reopen ordinary PowerShell. Use a checkout containing PLAT-02. The first build can take a while.

```powershell
git clone https://github.com/SanderSpiegelaar/wuwakit.git
cd wuwakit
rustup default stable-x86_64-pc-windows-msvc
cargo build --locked -p wuwakit-desktop --example overlay_check
$dx = 'DX12' # change to DX11 if used by the game
```

1. Turn HDR off. Set the game to borderless and open a menu with a harmless clickable tab well inside the window. Run the first command below.
2. Within eight seconds switch back to the window titled `Wuthering Waves` and hover the tab. When the magenta rectangle appears, click its center once within six seconds. Confirm the tab changes and the game keeps focus. Keep the game foreground until the rectangle disappears. If invisible, wait 25 seconds before switching back.
3. Switch to fullscreen and repeat with the second command. Run the commands separately.

```powershell
.\target\debug\examples\overlay_check.exe borderless $dx
.\target\debug\examples\overlay_check.exe fullscreen $dx
```

Copy each console block from PLAT-02 onward and add whether the marker drew with a transparent surround, the click worked, focus stayed, and the named PNG shows the game without the HUD. Report any errors. Keep PNGs local unless reviewed for private details. Enter the observations above.

The mode, DX version and SDR setting are operator supplied. The GPU list shows installed adapters. WGC targets only the foreground game window selected after the countdown. A zero count of exact magenta pixels is meaningful only with a visible HUD and a valid game image. Inspect for black frames, color conversion and naturally magenta pixels. If drawing or passthrough fails, check widget compatibility and try the [documented fallback](desktop/scanner.md#overlay) before DESK. If that also fails, stop for the owner's decision.
