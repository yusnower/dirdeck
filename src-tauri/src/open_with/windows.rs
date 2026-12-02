use super::{Candidate, BROWSER_EXTENSIONS};
use crate::git::canonical;
use std::env;
use std::path::{Path, PathBuf};
use winreg::enums::{KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
use winreg::{RegKey, HKCU, HKLM};

const APP_PATHS: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths";
pub(super) const TERMINAL_ID: &str = "terminal:windows-terminal";
pub(super) const TERMINAL_COMMAND: &str = r#""{executable}" -d "{path}""#;

const TEXT_EXTENSIONS: &[&str] = &[
    "txt", "md", "markdown", "log", "ini", "conf", "cfg", "json", "yaml", "yml", "toml", "xml",
    "csv", "tsv", "html", "htm", "css", "js", "ts", "rs", "py", "sh", "ps1", "bat", "cmd",
];

struct InstalledApps {
    app_paths: Vec<RegKey>,
    install_roots: Vec<PathBuf>,
    path_dirs: Vec<PathBuf>,
}

impl InstalledApps {
    fn discover() -> Self {
        let mut app_paths = vec![];
        for (root, views) in [
            (HKCU, &[0][..]),
            (HKLM, &[0, KEY_WOW64_64KEY, KEY_WOW64_32KEY][..]),
        ] {
            for view in views {
                if let Ok(key) = root.open_subkey_with_flags(APP_PATHS, KEY_READ | view) {
                    app_paths.push(key);
                }
            }
        }

        let mut install_roots = vec![];
        if let Some(local) = env_dir("LOCALAPPDATA") {
            install_roots.push(local.join("Programs"));
            install_roots.push(local);
        }
        for variable in ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"] {
            if let Some(dir) = env_dir(variable) {
                if !install_roots.contains(&dir) {
                    install_roots.push(dir);
                }
            }
        }

        let path_dirs = env::var_os("PATH")
            .map(|path| {
                env::split_paths(&path)
                    .filter(|dir| dir.is_absolute())
                    .collect()
            })
            .unwrap_or_default();
        Self {
            app_paths,
            install_roots,
            path_dirs,
        }
    }

    fn find(&self, exe: &str, folders: &[&str]) -> Option<PathBuf> {
        for registry in &self.app_paths {
            if let Some(path) = registered_executable(registry, exe) {
                return Some(path);
            }
        }

        self.install_roots
            .iter()
            .flat_map(|root| {
                folders
                    .iter()
                    .map(move |folder| root.join(folder).join(exe))
            })
            .chain(self.path_dirs.iter().map(|dir| dir.join(exe)))
            .chain(self.path_dirs.iter().filter_map(|dir| {
                // The VS Code installer adds its bin folder to PATH. The
                // GUI executable is one level above the CLI launcher.
                let parent = dir.parent()?;
                dir.file_name()?
                    .eq_ignore_ascii_case("bin")
                    .then(|| parent.join(exe))
            }))
            .find_map(existing_executable)
    }
}

fn env_dir(variable: &str) -> Option<PathBuf> {
    env::var_os(variable)
        .map(PathBuf::from)
        .filter(|dir| dir.is_absolute())
}

fn registered_executable(app_paths: &RegKey, exe: &str) -> Option<PathBuf> {
    let registration = app_paths.open_subkey(exe).ok()?;
    let path: String = registration.get_value("").ok()?;
    let path = path.trim().trim_matches('"');
    let path = if let Some((variable, suffix)) =
        path.strip_prefix('%').and_then(|path| path.split_once('%'))
    {
        env_dir(variable)?.join(suffix.trim_start_matches(['\\', '/']))
    } else {
        PathBuf::from(path)
    };
    existing_executable(path)
}

fn existing_executable(mut path: PathBuf) -> Option<PathBuf> {
    if path.extension().is_none() {
        path.set_extension("exe");
    }
    super::is_application(&path).then(|| canonical(&path))
}

fn candidate(id: &str, name: &str, kind: &'static str, priority: u8, app: PathBuf) -> Candidate {
    Candidate {
        id: id.into(),
        name: name.into(),
        application: Some(app),
        kind,
        priority,
        supports_files: true,
        supports_folders: true,
        extensions: vec![],
        command: crate::models::default_open_with_command(),
    }
}

pub(super) fn candidates() -> Vec<Candidate> {
    let installed = InstalledApps::discover();
    let mut apps = vec![];

    for (id, name, exe, folders) in [
        (
            "editor:vscode",
            "VS Code",
            "Code.exe",
            &["Microsoft VS Code"][..],
        ),
        (
            "editor:vscode-insiders",
            "VS Code Insiders",
            "Code - Insiders.exe",
            &["Microsoft VS Code Insiders"][..],
        ),
        ("editor:cursor", "Cursor", "Cursor.exe", &["cursor"][..]),
        (
            "editor:windsurf",
            "Windsurf",
            "Windsurf.exe",
            &["Windsurf"][..],
        ),
        (
            "editor:sublime-text",
            "Sublime Text",
            "sublime_text.exe",
            &["Sublime Text", "Sublime Text 3"][..],
        ),
    ] {
        if let Some(path) = installed.find(exe, folders) {
            apps.push(candidate(id, name, "editor", 10 + apps.len() as u8, path));
        }
    }
    if let Some(path) = installed.find("notepad++.exe", &["Notepad++"]) {
        let mut app = candidate("editor:notepad-plus-plus", "Notepad++", "editor", 20, path);
        app.supports_folders = false;
        apps.push(app);
    }

    let terminal_alias = env_dir("LOCALAPPDATA")
        .map(|local| local.join(r"Microsoft\WindowsApps\wt.exe"))
        .filter(|alias| alias.is_file());
    if let Some(path) = terminal_alias.or_else(|| installed.find("wt.exe", &[])) {
        let mut app = candidate(TERMINAL_ID, "Windows Terminal", "terminal", 30, path);
        app.supports_files = false;
        app.command = TERMINAL_COMMAND.into();
        apps.push(app);
    }

    if let Some(system) = env_dir("SystemRoot") {
        if let Some(path) = existing_executable(system.join("explorer.exe")) {
            let mut app = candidate("explorer", "File Explorer", "finder", 50, path);
            app.supports_files = false;
            apps.push(app);
        }
        if let Some(path) = existing_executable(system.join(r"System32\notepad.exe")) {
            let mut app = candidate("editor:notepad", "Notepad", "editor", 55, path);
            app.supports_folders = false;
            app.extensions = TEXT_EXTENSIONS.iter().map(|ext| (*ext).into()).collect();
            apps.push(app);
        }
    }

    for (id, name, exe, folders) in [
        (
            "browser:edge",
            "Microsoft Edge",
            "msedge.exe",
            &[r"Microsoft\Edge\Application"][..],
        ),
        (
            "browser:chrome",
            "Google Chrome",
            "chrome.exe",
            &[r"Google\Chrome\Application"][..],
        ),
        (
            "browser:firefox",
            "Mozilla Firefox",
            "firefox.exe",
            &["Mozilla Firefox"][..],
        ),
    ] {
        if let Some(path) = installed.find(exe, folders) {
            let mut app = candidate(id, name, "browser", 70, path);
            app.supports_folders = false;
            app.extensions = BROWSER_EXTENSIONS.iter().map(|ext| (*ext).into()).collect();
            apps.push(app);
        }
    }
    apps
}

/// Windows Terminal can use the child's working directory as its start path.
pub(super) fn terminal_command(command: &mut std::process::Command, path: &Path) {
    command.args(["-d", "."]).current_dir(path);
}

pub(super) fn application_icon(path: &Path) -> Option<String> {
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null_mut;
    use windows_sys::Win32::Graphics::Gdi::{
        CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GdiFlush, GetDC,
        GetDIBits, PatBlt, ReleaseDC, SelectObject, BITMAPINFO, BI_RGB, BLACKNESS, DIB_RGB_COLORS,
        WHITENESS,
    };
    use windows_sys::Win32::UI::Shell::ExtractIconExW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{DestroyIcon, DrawIconEx, DI_NORMAL};

    const SIZE: i32 = 32;
    const PIXELS: usize = (SIZE * SIZE) as usize;
    let native = crate::platform::windows_launch_path(path);
    let wide: Vec<u16> = std::ffi::OsStr::new(&native)
        .encode_wide()
        .chain([0])
        .collect();
    let mut icon = null_mut();

    let pixels = unsafe {
        if ExtractIconExW(wide.as_ptr(), 0, &mut icon, null_mut(), 1) != 1 || icon.is_null() {
            return None;
        }
        let screen = GetDC(null_mut());
        if screen.is_null() {
            DestroyIcon(icon);
            return None;
        }
        let dc = CreateCompatibleDC(screen);
        let bitmap = CreateCompatibleBitmap(screen, SIZE, SIZE);
        ReleaseDC(null_mut(), screen);

        let pixels = (|| {
            if dc.is_null() || bitmap.is_null() {
                return None;
            }

            let draw = |background| {
                let previous = SelectObject(dc, bitmap);
                if previous.is_null() {
                    return None;
                }
                let drawn = PatBlt(dc, 0, 0, SIZE, SIZE, background) != 0
                    && DrawIconEx(dc, 0, 0, icon, SIZE, SIZE, 0, null_mut(), DI_NORMAL) != 0;
                let flushed = GdiFlush() != 0;
                // GetDIBits requires the bitmap to be deselected before copying.
                let restored = !SelectObject(dc, previous).is_null();
                if !drawn || !flushed || !restored {
                    return None;
                }

                let mut info = BITMAPINFO::default();
                info.bmiHeader.biSize = std::mem::size_of_val(&info.bmiHeader) as u32;
                info.bmiHeader.biWidth = SIZE;
                info.bmiHeader.biHeight = -SIZE;
                info.bmiHeader.biPlanes = 1;
                info.bmiHeader.biBitCount = 32;
                info.bmiHeader.biCompression = BI_RGB;
                let mut pixels = vec![0u32; PIXELS];
                let rows = GetDIBits(
                    dc,
                    bitmap,
                    0,
                    SIZE as u32,
                    pixels.as_mut_ptr().cast(),
                    &mut info,
                    DIB_RGB_COLORS,
                );
                (rows == SIZE).then_some(pixels)
            };

            // The two backgrounds let us recover opacity for alpha icons
            // and for icons with a legacy AND mask.
            let black = draw(BLACKNESS)?;
            let white = draw(WHITENESS)?;
            let mut rgba = Vec::with_capacity(PIXELS * 4);
            for (dark, light) in black.into_iter().zip(white) {
                let [blue, green, red, _] = dark.to_le_bytes();
                let alpha = 255 - light.to_le_bytes()[0].saturating_sub(blue);
                for channel in [red, green, blue] {
                    rgba.push(
                        (u32::from(channel) * 255)
                            .checked_div(u32::from(alpha))
                            .unwrap_or(0)
                            .min(255) as u8,
                    );
                }
                rgba.push(alpha);
            }
            Some(rgba)
        })();
        if !dc.is_null() {
            DeleteDC(dc);
        }
        if !bitmap.is_null() {
            DeleteObject(bitmap);
        }
        DestroyIcon(icon);
        pixels
    }?;
    let image = image::RgbaImage::from_raw(SIZE as u32, SIZE as u32, pixels)?;
    super::icon_data(image.into())
}

#[cfg(test)]
mod windows_open_with_tests {
    use super::*;
    use base64::Engine as _;
    use std::fs;

    #[test]
    fn extracts_application_icon_as_rgba_png() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("icons/icon.ico");
        let data = application_icon(&path).expect("extract icon");
        let png = base64::engine::general_purpose::STANDARD
            .decode(data.strip_prefix("data:image/png;base64,").unwrap())
            .unwrap();
        let image = image::load_from_memory(&png).unwrap().to_rgba8();
        assert_eq!(image.dimensions(), (32, 32));
        assert!(image.pixels().any(|pixel| pixel[3] != 0));
    }

    #[test]
    fn finds_executables_in_install_folders_and_next_to_cli_launchers() {
        let temp = tempfile::tempdir().unwrap();
        let install = temp.path().join("Microsoft VS Code");
        let bin = install.join("bin");
        fs::create_dir_all(&bin).unwrap();
        let code = install.join("Code.exe");
        fs::write(&code, []).unwrap();
        fs::write(bin.join("code.cmd"), []).unwrap();

        let mut installed = InstalledApps {
            app_paths: vec![],
            install_roots: vec![temp.path().to_path_buf()],
            path_dirs: vec![],
        };
        assert_eq!(
            installed.find("Code.exe", &["Microsoft VS Code"]),
            Some(canonical(&code))
        );
        installed.install_roots.clear();
        installed.path_dirs.push(bin);
        assert_eq!(installed.find("Code.exe", &[]), Some(canonical(&code)));
        assert!(installed.find("code.cmd", &[]).is_none());
        fs::remove_file(code).unwrap();
        assert!(installed.find("Code.exe", &[]).is_none());
    }

    #[test]
    fn registry_lookup_accepts_only_existing_executables() {
        let hive = HKCU;
        let name = format!(r"Software\DirDeckTest-{}", uuid::Uuid::new_v4());
        let (key, _) = hive.create_subkey(&name).unwrap();
        let (entry, _) = key.create_subkey("Test.exe").unwrap();
        let temp = tempfile::tempdir().unwrap();
        let exe = temp.path().join("My Editor.exe");
        fs::write(&exe, []).unwrap();
        entry
            .set_value("", &exe.with_extension("").as_os_str())
            .unwrap();
        let valid = registered_executable(&key, "Test.exe");
        fs::remove_file(&exe).unwrap();
        let missing = registered_executable(&key, "Test.exe");
        drop(entry);
        drop(key);
        hive.delete_subkey_all(&name).unwrap();
        assert_eq!(valid, Some(canonical(temp.path()).join("My Editor.exe")));
        assert!(missing.is_none());
    }

    #[test]
    fn system_programs_are_listed_and_filtered_by_target() {
        let dir = tempfile::tempdir().unwrap();
        let text = dir.path().join("note.txt");
        fs::write(&text, []).unwrap();
        let builtins = super::super::list_builtins();
        assert!(builtins.iter().any(|app| app.id == "explorer"));
        assert!(builtins.iter().any(|app| app.id == "editor:notepad"));
        let for_file = super::super::list(&text, &builtins);
        assert!(for_file.iter().any(|app| app.id == "editor:notepad"));
        assert!(!for_file.iter().any(|app| app.id == "explorer"));
        let for_directory = super::super::list(dir.path(), &builtins);
        assert!(for_directory.iter().any(|app| app.id == "explorer"));
        assert!(!for_directory.iter().any(|app| app.id == "editor:notepad"));
    }

    #[test]
    fn a_manually_configured_program_keeps_its_command() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("note.txt");
        fs::write(&target, []).unwrap();

        let notepad = env_dir("SystemRoot").unwrap().join(r"System32\notepad.exe");
        let command = r#""{executable}" "{path}" --custom-option"#;
        let mut prefs = crate::models::Preferences {
            custom_open_with_apps: vec![crate::models::CustomOpenWithApp {
                name: "My preferred editor".into(),
                path: crate::git::display_path(&notepad),
                command: command.into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        super::super::initialize(&mut prefs);
        let apps = super::super::list(&target, prefs.open_with_apps.as_deref().unwrap());
        let app = apps.iter().find(|app| app.kind == "custom").unwrap();
        assert_eq!(app.name, "My preferred editor");
        assert_eq!(app.command, command);
        assert!(!apps.iter().any(|app| app.id == "editor:notepad"));
    }
}
