//! Resolve a selected folder or look for a Windows installation.
use crate::Error;
use std::path::{Path, PathBuf};

pub fn game_folder(folder: &Path) -> Result<PathBuf, Error> {
    [folder.to_owned(), folder.join("Wuthering Waves Game")]
        .into_iter()
        .find(|root| root.join("Client").is_dir())
        .ok_or(Error::InstallNotFound)
}

pub fn discover() -> Result<PathBuf, Error> {
    #[cfg(windows)]
    {
        for drive in ['C', 'D', 'E', 'F'] {
            let root = PathBuf::from(format!(r"{drive}:\"));
            for path in [
                "Wuthering Waves Game",
                "Wuthering Waves",
                "Program Files/Wuthering Waves",
                "SteamLibrary/steamapps/common/Wuthering Waves",
                "Program Files (x86)/Steam/steamapps/common/Wuthering Waves",
                "Program Files/Epic Games/WutheringWavesj3oFh",
            ] {
                if let Ok(folder) = game_folder(&root.join(path)) {
                    return Ok(folder);
                }
            }
        }
        if let Some(folder) = uninstall_folder() {
            return Ok(folder);
        }
    }
    Err(Error::InstallNotFound)
}

#[cfg(windows)]
fn uninstall_folder() -> Option<PathBuf> {
    use winreg::{
        RegKey,
        enums::{
            HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
        },
    };
    const UNINSTALL: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";
    for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for view in [KEY_WOW64_64KEY, KEY_WOW64_32KEY] {
            let access = KEY_READ | view;
            let Ok(entries) = RegKey::predef(hive).open_subkey_with_flags(UNINSTALL, access) else {
                continue;
            };
            for key in entries.enum_keys().flatten() {
                let Ok(entry) = entries.open_subkey_with_flags(key, access) else {
                    continue;
                };
                let Ok(name) = entry.get_value::<String, _>("DisplayName") else {
                    continue;
                };
                if name.to_ascii_lowercase().contains("wuthering waves")
                    // The standalone launcher writes InstallPath.
                    && let Some(folder) = ["InstallPath", "InstallLocation"]
                        .into_iter()
                        .filter_map(|value| entry.get_value::<String, _>(value).ok())
                        .filter(|path| !path.is_empty())
                        .find_map(|path| game_folder(Path::new(&path)).ok())
                {
                    return Some(folder);
                }
            }
        }
    }
    None
}
