use crate::error::{AppError, AppResult};
use crate::models::EditorInfo;
use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

/// How long a detection result stays valid.
///
/// Detection walks /Applications and every PATH entry, which is far too slow
/// to repeat on every "Open in IDE"; the installed set only changes when the
/// user installs or removes an IDE.
const DETECT_TTL: Duration = Duration::from_secs(300);

#[derive(Debug, Clone)]
enum Launch {
    MacApp(PathBuf),
    Command(PathBuf),
}

#[derive(Debug, Clone)]
struct Detected {
    info: EditorInfo,
    launch: Launch,
    priority: u8,
}

fn classify_app(stem: &str) -> Option<(String, String, String, u8)> {
    let lower = stem.to_lowercase();

    if lower.contains("visual studio code - insiders") {
        return Some((
            "vscode".into(),
            "VS Code Insiders".into(),
            "vscode".into(),
            30,
        ));
    }
    if lower.contains("visual studio code") {
        return Some(("vscode".into(), "VS Code".into(), "vscode".into(), 10));
    }
    if lower.contains("cursor") {
        return Some(("cursor".into(), "Cursor".into(), "cursor".into(), 12));
    }
    if lower.contains("zed") {
        return Some(("zed".into(), "Zed".into(), "zed".into(), 20));
    }
    if lower.contains("sublime text") {
        return Some((
            "sublime-text".into(),
            "Sublime Text".into(),
            "sublime".into(),
            25,
        ));
    }
    if lower.contains("xcode") {
        return Some(("xcode".into(), "Xcode".into(), "xcode".into(), 40));
    }
    if lower.contains("android studio") {
        return Some((
            "android-studio".into(),
            "Android Studio".into(),
            "jetbrains".into(),
            15,
        ));
    }
    if lower.contains("intellij idea") {
        if lower.contains("community") {
            return Some((
                "intellij-idea-community".into(),
                "IntelliJ IDEA Community".into(),
                "jetbrains".into(),
                14,
            ));
        }
        if lower.contains("ultimate") {
            return Some((
                "intellij-idea-ultimate".into(),
                "IntelliJ IDEA Ultimate".into(),
                "jetbrains".into(),
                14,
            ));
        }
        return Some((
            "intellij-idea".into(),
            "IntelliJ IDEA".into(),
            "jetbrains".into(),
            14,
        ));
    }
    let jetbrains = [
        ("webstorm", "WebStorm"),
        ("goland", "GoLand"),
        ("pycharm", "PyCharm"),
        ("phpstorm", "PhpStorm"),
        ("rubymine", "RubyMine"),
        ("clion", "CLion"),
        ("rider", "Rider"),
        ("datagrip", "DataGrip"),
        ("rustrover", "RustRover"),
        ("fleet", "Fleet"),
        ("aqua", "Aqua"),
        ("writerside", "Writerside"),
        ("air", "Air"),
    ];
    for (id, name) in jetbrains {
        if lower == id || lower.contains(&format!(" {id}")) || lower.starts_with(&format!("{id} "))
        {
            return Some((id.into(), name.into(), "jetbrains".into(), 15));
        }
    }
    None
}

fn app_roots() -> Vec<PathBuf> {
    let mut roots = vec![PathBuf::from("/Applications")];
    if let Some(home) = env::var_os("HOME") {
        roots.push(PathBuf::from(home).join("Applications"));
    }
    roots
}

fn collect_apps(dir: &Path, depth: u32, out: &mut Vec<PathBuf>) {
    if depth == 0 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if path.extension().map(|ext| ext == "app").unwrap_or(false) {
            out.push(path);
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.ends_with(".app") {
            continue;
        }
        if matches!(
            name.as_str(),
            "Contents" | "Resources" | "Frameworks" | "MacOS" | "PlugIns"
        ) {
            continue;
        }
        collect_apps(&path, depth - 1, out);
    }
}

fn path_candidates() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = env::var_os("PATH")
        .map(|value| env::split_paths(&value).collect())
        .unwrap_or_default();
    dirs.push(PathBuf::from("/usr/local/bin"));
    dirs.push(PathBuf::from("/opt/homebrew/bin"));
    if let Some(home) = env::var_os("HOME") {
        let home = PathBuf::from(home);
        dirs.push(home.join(".local/bin"));
        dirs.push(home.join("Library/Application Support/JetBrains/Toolbox/scripts"));
    }
    dirs
}

fn find_executable(name: &str) -> Option<PathBuf> {
    for dir in path_candidates() {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn cli_editor(name: &str) -> Option<(&'static str, &'static str, &'static str)> {
    match name {
        "code" => Some(("vscode", "VS Code", "vscode")),
        "cursor" => Some(("cursor", "Cursor", "cursor")),
        "zed" => Some(("zed", "Zed", "zed")),
        "subl" => Some(("sublime-text", "Sublime Text", "sublime")),
        "idea" => Some(("intellij-idea", "IntelliJ IDEA", "jetbrains")),
        "webstorm" => Some(("webstorm", "WebStorm", "jetbrains")),
        "goland" => Some(("goland", "GoLand", "jetbrains")),
        "pycharm" => Some(("pycharm", "PyCharm", "jetbrains")),
        "phpstorm" => Some(("phpstorm", "PhpStorm", "jetbrains")),
        "rubymine" => Some(("rubymine", "RubyMine", "jetbrains")),
        "clion" => Some(("clion", "CLion", "jetbrains")),
        "rider" => Some(("rider", "Rider", "jetbrains")),
        "studio" => Some(("android-studio", "Android Studio", "jetbrains")),
        "datagrip" => Some(("datagrip", "DataGrip", "jetbrains")),
        "rustrover" => Some(("rustrover", "RustRover", "jetbrains")),
        "fleet" => Some(("fleet", "Fleet", "jetbrains")),
        "air" => Some(("air", "Air", "jetbrains")),
        _ => None,
    }
}

fn detect() -> Vec<Detected> {
    let mut found: HashMap<String, Detected> = HashMap::new();
    let mut apps = Vec::new();
    for root in app_roots() {
        collect_apps(&root, 3, &mut apps);
    }

    for app in apps {
        let name = app
            .file_stem()
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_default();
        let Some((id, display, family, priority)) = classify_app(&name) else {
            continue;
        };
        let info = EditorInfo {
            id: id.to_string(),
            name: display,
            family,
            detail: Some(app.to_string_lossy().into_owned()),
        };
        let detected = Detected {
            info,
            launch: Launch::MacApp(app.clone()),
            priority,
        };
        match found.get(&id) {
            Some(existing) if existing.priority <= priority => {}
            _ => {
                found.insert(id, detected);
            }
        }
    }

    for cli in [
        "code",
        "cursor",
        "zed",
        "subl",
        "idea",
        "webstorm",
        "goland",
        "pycharm",
        "phpstorm",
        "rubymine",
        "clion",
        "rider",
        "studio",
        "datagrip",
        "rustrover",
        "fleet",
        "air",
    ] {
        let Some((id, name, family)) = cli_editor(cli) else {
            continue;
        };
        if found.contains_key(id) {
            continue;
        }
        if cli == "idea" && found.keys().any(|key| key.starts_with("intellij-idea")) {
            continue;
        }
        let Some(executable) = find_executable(cli) else {
            continue;
        };
        let info = EditorInfo {
            id: id.to_string(),
            name: name.to_string(),
            family: family.to_string(),
            detail: Some(executable.to_string_lossy().into_owned()),
        };
        found.insert(
            id.to_string(),
            Detected {
                info,
                launch: Launch::Command(executable),
                priority: 25,
            },
        );
    }

    let mut out: Vec<Detected> = found.into_values().collect();
    out.sort_by(|a, b| {
        a.priority
            .cmp(&b.priority)
            .then_with(|| a.info.name.to_lowercase().cmp(&b.info.name.to_lowercase()))
    });
    out
}

pub fn list() -> Vec<EditorInfo> {
    detected_editors()
        .into_iter()
        .map(|item| item.info)
        .collect()
}

/// Cached detection result.
struct DetectCache {
    detected: Vec<Detected>,
    expires_at: Instant,
}

fn detect_cache() -> &'static Mutex<Option<DetectCache>> {
    static CACHE: OnceLock<Mutex<Option<DetectCache>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

/// Detect the installed editors, reusing the previous result while it is
/// still fresh.
///
/// The cache is a module level static on purpose: `app_state` is owned by
/// another part of the app and does not need to know about detection.
fn detected_editors() -> Vec<Detected> {
    let mut guard = detect_cache().lock().unwrap_or_else(|err| err.into_inner());
    let now = Instant::now();
    if let Some(entry) = guard.as_ref() {
        if now < entry.expires_at {
            return entry.detected.clone();
        }
    }
    let detected = detect();
    *guard = Some(DetectCache {
        detected: detected.clone(),
        expires_at: now.checked_add(DETECT_TTL).unwrap_or(now),
    });
    detected
}

fn open_with_app(app: &Path, path: &Path) -> AppResult<()> {
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open")
            .arg("-a")
            .arg(app)
            .arg(path)
            .status()
            .map_err(AppError::from)?;
        if status.success() {
            return Ok(());
        }
        Err(AppError::new(
            "editor_not_found",
            format!("Could not open {} in the selected IDE", path.display()),
        ))
    }

    #[cfg(not(target_os = "macos"))]
    {
        Command::new(app)
            .arg(path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|err| {
                AppError::new(
                    "editor_not_found",
                    format!("Could not launch the IDE: {err}"),
                )
            })?;
        Ok(())
    }
}

pub fn open(editor_id: &str, path: &Path) -> AppResult<()> {
    let detected = detected_editors();
    let Some(editor) = detected.into_iter().find(|item| item.info.id == editor_id) else {
        return Err(AppError::new(
            "editor_not_found",
            "The selected IDE was not found on this machine",
        ));
    };
    match editor.launch {
        Launch::MacApp(app) => open_with_app(&app, path),
        Launch::Command(command) => {
            Command::new(command)
                .arg(path)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|err| {
                    AppError::new(
                        "editor_not_found",
                        format!("Could not launch the selected IDE: {err}"),
                    )
                })?;
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_common_editors() {
        assert_eq!(classify_app("Visual Studio Code").unwrap().0, "vscode");
        assert_eq!(classify_app("WebStorm").unwrap().0, "webstorm");
        assert_eq!(classify_app("GoLand").unwrap().0, "goland");
        assert_eq!(
            classify_app("IntelliJ IDEA Ultimate").unwrap().0,
            "intellij-idea-ultimate"
        );
        assert_eq!(classify_app("Android Studio").unwrap().0, "android-studio");
        assert!(classify_app("Figma").is_none());
    }

    #[test]
    fn missing_editor_returns_structured_error() {
        let error = open("definitely-not-installed-editor", Path::new("/tmp")).unwrap_err();
        assert_eq!(error.code, "editor_not_found");
    }
}
