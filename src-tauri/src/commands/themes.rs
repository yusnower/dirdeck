//! The themes of the app.
//!
//! A theme is a theme of VS Code. There are two kinds, and the app reads both
//! the same way:
//!
//! - a **colour theme** is a JSON file with the colours of the workbench and
//!   the scope rules of the syntax highlighting;
//! - an **icon theme** is a JSON file with the icons of the files and the
//!   folders, either as images or as characters of a font.
//!
//! The app ships a handful of colour themes, and the user can add any other
//! one — the community adds new themes every day, so nothing here may assume a
//! fixed list.
//!
//! The files of the shipped themes live in `src-tauri/themes/` and are part
//! of the binary. The files of the user live in the `themes` directory of the
//! data directory, and a user theme with the same name as a shipped one
//! replaces it. The files of an icon theme bring their images and their fonts
//! with them, in a folder of their own.

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use base64::Engine;
use notify::Watcher;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::{Emitter, Manager, State};

/// The themes that ship with the app.
///
/// The file name is the name of the file in `src-tauri/themes/`, the id is
/// what the preferences store.
const SHIPPED: [(&str, &str, &str, &str); 7] = [
    ("dark-plus", "Dark+", "dark_plus.json", "color"),
    ("light-plus", "Light+", "light_plus.json", "color"),
    ("dark-modern", "Dark Modern", "dark_modern.json", "color"),
    ("light-modern", "Light Modern", "light_modern.json", "color"),
    ("monokai", "Monokai", "monokai.json", "color"),
    (
        "solarized-dark",
        "Solarized Dark",
        "solarized_dark.json",
        "color",
    ),
    // The icon theme of Material is the one most people use; it brings its
    // own images, so it lives in the resources of the app.
    (
        "material-icon-theme",
        "Material Icon Theme",
        "material/material-icons.json",
        "icon",
    ),
];

/// The files of the shipped themes that are only ever included by another
/// theme, and never shown on their own.
const SUPPORTING: [(&str, &str); 2] = [
    ("dark_vs.json", include_str!("../../themes/dark_vs.json")),
    ("light_vs.json", include_str!("../../themes/light_vs.json")),
];

/// A theme of the app.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeEntry {
    /// The identifier the preferences store.
    pub id: String,
    /// The name the picker shows.
    pub name: String,
    /// The file the theme is read from, relative to the themes directory.
    pub file: String,
    /// `shipped` or `user`.
    pub origin: String,
    /// `color` or `icon`.
    pub theme_type: String,
}

/// The content of a file that belongs to a theme.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeAsset {
    /// The kind of the file, for the `data:` URL of an image.
    pub mime: String,
    /// The content of the file, encoded.
    pub base64: String,
}

/// The themes that ship with the app, with their contents.
fn shipped_files() -> HashMap<&'static str, &'static str> {
    let mut files = HashMap::new();
    files.insert(
        "dark_plus.json",
        include_str!("../../themes/dark_plus.json"),
    );
    files.insert(
        "light_plus.json",
        include_str!("../../themes/light_plus.json"),
    );
    files.insert(
        "dark_modern.json",
        include_str!("../../themes/dark_modern.json"),
    );
    files.insert(
        "light_modern.json",
        include_str!("../../themes/light_modern.json"),
    );
    files.insert("monokai.json", include_str!("../../themes/monokai.json"));
    files.insert(
        "solarized_dark.json",
        include_str!("../../themes/solarized_dark.json"),
    );
    files.insert("dark_vs.json", SUPPORTING[0].1);
    files.insert("light_vs.json", SUPPORTING[1].1);
    files
}

/// The directory that holds the themes of the user.
pub fn themes_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("themes")
}

/// The identifier of a theme file: the name without the extension.
fn theme_id(file_name: &str) -> String {
    file_name
        .rsplit('/')
        .next()
        .unwrap_or(file_name)
        .trim_end_matches(".json")
        .replace(' ', "-")
        .to_string()
}

/// The name a theme shows itself under.
///
/// The name of a VS Code theme is its `name` field; a file without one falls
/// back to its identifier.
fn display_name(file_name: &str, content: &str) -> String {
    let fallback = theme_id(file_name);
    // The name of the theme is a plain string in the file; looking for it by
    // hand keeps the file readable for a theme that is not valid JSON.
    if let Some(index) = content.find("\"name\"") {
        let rest = &content[index + 6..];
        if let Some(start) = rest.find('"') {
            let value = &rest[start + 1..];
            if let Some(end) = value.find('"') {
                let name = value[..end].trim();
                if !name.is_empty() {
                    return name.to_string();
                }
            }
        }
    }
    fallback
}

/// Whether a theme file is a colour theme or an icon theme.
fn theme_type(content: &str) -> &'static str {
    if content.contains("iconDefinitions") {
        "icon"
    } else {
        "color"
    }
}

/// Resolve a file of the themes directory.
///
/// The path may point into a folder of a theme, but it may never leave the
/// themes directory.
fn resolve_in_themes(root: &Path, file: &str) -> Option<PathBuf> {
    if file.is_empty() || file.len() > 512 || file.contains('\0') {
        return None;
    }
    if file.split('/').any(|part| part == "..") {
        return None;
    }
    let root = root.canonicalize().ok()?;
    let path = root.join(file).canonicalize().ok()?;
    if !path.starts_with(&root) {
        return None;
    }
    Some(path)
}

/// Every theme of the app: the shipped ones and the ones of the user.
#[tauri::command]
pub fn list_themes(state: State<'_, AppState>) -> Vec<ThemeEntry> {
    list_themes_in(state.data_dir.as_path())
}

/// The themes of a data directory.
fn list_themes_in(data_dir: &Path) -> Vec<ThemeEntry> {
    let mut entries: Vec<ThemeEntry> = Vec::new();
    let mut seen: Vec<String> = Vec::new();

    // The themes of the user come first, so a user theme with the same name
    // as a shipped one replaces it.
    if let Ok(entries_of_user) = user_themes(data_dir) {
        for entry in entries_of_user {
            seen.push(entry.id.clone());
            entries.push(entry);
        }
    }

    for (id, name, file, theme_type) in SHIPPED {
        if seen.iter().any(|value| value == id) {
            continue;
        }
        entries.push(ThemeEntry {
            id: id.to_string(),
            name: name.to_string(),
            file: file.to_string(),
            origin: "shipped".to_string(),
            theme_type: theme_type.to_string(),
        });
    }

    entries
}

/// The themes of the user, read from the themes directory.
///
/// A theme may live in a folder of its own, because an icon theme brings its
/// images and its fonts with it, so the directory is walked.
fn user_themes(data_dir: &Path) -> AppResult<Vec<ThemeEntry>> {
    let dir = themes_dir(data_dir);
    let mut entries = Vec::new();
    collect_user_themes(&dir, &dir, 0, &mut entries);
    entries.sort_by_key(|entry| entry.name.to_lowercase());
    Ok(entries)
}

/// The themes of a folder and of the folders below it.
fn collect_user_themes(root: &Path, dir: &Path, depth: usize, entries: &mut Vec<ThemeEntry>) {
    if depth > 3 {
        return;
    }
    let Ok(read) = std::fs::read_dir(dir) else {
        return;
    };
    for item in read.flatten() {
        let path = item.path();
        if path.is_dir() {
            collect_user_themes(root, &path, depth + 1, entries);
            continue;
        }
        if path.extension().and_then(|value| value.to_str()) != Some("json") {
            continue;
        }
        let content = std::fs::read_to_string(&path).unwrap_or_default();
        // A folder of a theme may hold other files; only the theme itself is
        // a theme.
        if !content.contains("iconDefinitions")
            && !content.contains("tokenColors")
            && !content.contains("\"colors\"")
        {
            continue;
        }
        let file = path
            .strip_prefix(root)
            .map(|value| value.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if file.is_empty() {
            continue;
        }
        entries.push(ThemeEntry {
            id: theme_id(&file),
            name: display_name(&file, &content),
            file,
            origin: "user".to_string(),
            theme_type: theme_type(&content).to_string(),
        });
    }
}

/// The content of a theme file.
///
/// The file may be one of the shipped ones, one of the files they include, or
/// one of the user.
#[tauri::command]
pub fn read_theme_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> Option<String> {
    // The themes of the user come first: a file with the same name as a
    // shipped one replaces it.
    read_theme_file_in(state.data_dir.as_path(), &name)
        .or_else(|| shipped_theme_file(&app, name.trim()))
}

/// The content of a theme file of a data directory.
fn read_theme_file_in(data_dir: &Path, name: &str) -> Option<String> {
    let file_name = name.trim();
    if file_name.is_empty() || !file_name.ends_with(".json") {
        return None;
    }
    user_theme_file(data_dir, file_name).or_else(|| {
        shipped_files()
            .get(file_name)
            .map(|content| (*content).to_string())
    })
}

/// The content of a theme file of the user.
fn user_theme_file(data_dir: &Path, file_name: &str) -> Option<String> {
    let root = themes_dir(data_dir);
    let path = resolve_in_themes(&root, file_name)?;
    std::fs::read_to_string(path).ok()
}

/// The content of a theme file that ships with the app.
///
/// The colour themes are part of the binary; the icon theme comes with the
/// resources of the app.
fn shipped_theme_file(app: &tauri::AppHandle, file_name: &str) -> Option<String> {
    if let Some(content) = shipped_files().get(file_name) {
        return Some((*content).to_string());
    }
    let dir = app.path().resource_dir().ok()?;
    std::fs::read_to_string(dir.join(file_name)).ok()
}

/// The content of a file that belongs to a theme.
///
/// An icon theme brings its images and its fonts with it; they live next to
/// the theme file and may be in a folder of their own. The path is relative
/// to the theme file and may never leave the themes directory.
#[tauri::command]
pub fn read_theme_asset(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    file: String,
    path: String,
) -> Option<ThemeAsset> {
    if let Some(asset) = user_theme_asset(state.data_dir.as_path(), file.trim(), path.trim()) {
        return Some(asset);
    }
    let (mime, content) = shipped_theme_asset(&app, file.trim(), path.trim())?;
    Some(ThemeAsset {
        mime,
        base64: base64::engine::general_purpose::STANDARD.encode(content),
    })
}

/// A file that belongs to a theme of the user.
fn user_theme_asset(data_dir: &Path, file: &str, path: &str) -> Option<ThemeAsset> {
    let root = themes_dir(data_dir);
    let theme_path = resolve_in_themes(&root, file)?;
    let asset = resolve_asset(&root, theme_path.parent()?, path)?;
    let content = std::fs::read(&asset).ok()?;
    Some(ThemeAsset {
        mime: mime_of(&asset).to_string(),
        base64: base64::engine::general_purpose::STANDARD.encode(content),
    })
}

/// A file that belongs to a theme that ships with the app.
fn shipped_theme_asset(
    app: &tauri::AppHandle,
    file: &str,
    path: &str,
) -> Option<(String, Vec<u8>)> {
    let dir = app.path().resource_dir().ok()?;
    let theme_path = dir.join(file);
    let asset = resolve_asset(&dir, theme_path.parent()?, path)?;
    let content = std::fs::read(&asset).ok()?;
    Some((mime_of(&asset).to_string(), content))
}

/// A file of a theme, resolved against the folder of the theme.
///
/// The path may walk out of the folder of the theme — a theme may keep its
/// images in a folder beside it — but it may never leave the root.
fn resolve_asset(root: &Path, theme_dir: &Path, path: &str) -> Option<PathBuf> {
    if path.is_empty() || path.contains('\0') {
        return None;
    }
    let root = root.canonicalize().ok()?;
    let asset = theme_dir.join(path).canonicalize().ok()?;
    if !asset.starts_with(&root) {
        return None;
    }
    Some(asset)
}

/// The kind of a file, for the `data:` URL of an image or a font.
fn mime_of(path: &Path) -> &'static str {
    match path.extension().and_then(|value| value.to_str()) {
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff") => "font/woff",
        Some("woff2") => "font/woff2",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("eot") => "application/vnd.ms-fontobject",
        _ => "application/octet-stream",
    }
}

/// The directory that holds the themes of the user.
#[tauri::command]
pub fn themes_directory(state: State<'_, AppState>) -> String {
    crate::git::display_path(&themes_dir(state.data_dir.as_path()))
}

/// Read a theme file that is not in the themes directory yet.
///
/// The frontend reads the file to find out which images and fonts it needs,
/// so that they can be copied along with it.
#[tauri::command]
pub fn read_theme_source(path: String) -> AppResult<String> {
    let source = PathBuf::from(path.trim());
    if source.extension().and_then(|value| value.to_str()) != Some("json") {
        return Err(AppError::invalid_argument("A theme has to be a JSON file"));
    }
    std::fs::read_to_string(&source)
        .map_err(|error| AppError::new("io_error", format!("The theme could not be read: {error}")))
}

/// Add a theme of the user.
///
/// The file is copied into the themes directory, so the theme stays there even
/// when the place it was downloaded from is cleaned up. The images and the
/// fonts of an icon theme are copied with it, in the same layout, so the
/// references inside the theme still point at them.
#[tauri::command]
pub fn import_theme(
    state: State<'_, AppState>,
    path: String,
    assets: Vec<String>,
) -> AppResult<ThemeEntry> {
    install_theme_file(
        Path::new(path.trim()),
        &themes_dir(state.data_dir.as_path()),
        &assets,
    )
}

/// Copy a theme and the files it needs into the themes directory.
fn install_theme_file(source: &Path, dir: &Path, assets: &[String]) -> AppResult<ThemeEntry> {
    if !source.is_file() {
        return Err(AppError::path_not_found(&source.display().to_string()));
    }
    let content = std::fs::read_to_string(source).map_err(|error| {
        AppError::new("io_error", format!("The theme could not be read: {error}"))
    })?;
    if !content.contains("tokenColors")
        && !content.contains("\"colors\"")
        && !content.contains("iconDefinitions")
    {
        return Err(AppError::invalid_argument(
            "The file is not a VS Code colour or icon theme",
        ));
    }

    let source_dir = source
        .parent()
        .ok_or_else(|| AppError::invalid_argument("The theme has no folder"))?;

    // The files of the theme keep their layout: the root is the folder they
    // all have in common, so a reference that walks out of the folder of the
    // theme still points at the right place.
    let mut root = source_dir.to_path_buf();
    for asset in assets {
        let path = Path::new(asset);
        let Some(folder) = path.parent() else {
            continue;
        };
        root = common_root(&root, folder);
    }

    let file_name = source
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| AppError::invalid_argument("The theme has no name"))?;
    let folder = dir.join(theme_id(file_name));
    std::fs::create_dir_all(&folder)?;

    let relative = relative_to(&root, source).unwrap_or_else(|| PathBuf::from(file_name));
    let target = folder.join(&relative);
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&target, &content)
        .map_err(|error| AppError::new("io_error", format!("The theme was not saved: {error}")))?;

    for asset in assets {
        let source_asset = PathBuf::from(asset);
        let Some(target_asset) = relative_to(&root, &source_asset) else {
            continue;
        };
        let target_asset = folder.join(target_asset);
        if let Some(parent) = target_asset.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let _ = std::fs::copy(&source_asset, &target_asset);
    }

    let file = relative
        .to_string_lossy()
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    Ok(ThemeEntry {
        id: theme_id(file_name),
        name: display_name(file_name, &content),
        file,
        origin: "user".to_string(),
        theme_type: theme_type(&content).to_string(),
    })
}

/// The folder two paths have in common.
fn common_root(a: &Path, b: &Path) -> PathBuf {
    let left: Vec<_> = a.components().collect();
    let right: Vec<_> = b.components().collect();
    let mut root = PathBuf::new();
    for (one, other) in left.iter().zip(right.iter()) {
        if one != other {
            break;
        }
        root.push(one.as_os_str());
    }
    if root.as_os_str().is_empty() {
        a.to_path_buf()
    } else {
        root
    }
}

/// The path of a file relative to a folder.
fn relative_to(root: &Path, path: &Path) -> Option<PathBuf> {
    path.strip_prefix(root)
        .ok()
        .map(|value| value.to_path_buf())
}

/// Remove a theme of the user.
///
/// A theme that ships with the app cannot be removed.
#[tauri::command]
pub fn remove_theme(state: State<'_, AppState>, name: String) -> AppResult<()> {
    let file_name = name.trim();
    if file_name.is_empty() || file_name.contains("..") {
        return Err(AppError::invalid_argument(
            "That is not the name of a theme",
        ));
    }
    if shipped_files().contains_key(file_name) {
        return Err(AppError::invalid_argument(
            "This theme ships with the app and cannot be removed",
        ));
    }
    let root = themes_dir(state.data_dir.as_path());
    let path =
        resolve_in_themes(&root, file_name).ok_or_else(|| AppError::path_not_found(file_name))?;
    if path.is_dir() {
        std::fs::remove_dir_all(&path)
    } else {
        std::fs::remove_file(&path)
    }
    .map_err(|error| AppError::new("io_error", format!("The theme was not removed: {error}")))
}

/// Watch the themes directory.
///
/// The user may drop a theme into the directory instead of importing it, and
/// the community adds new themes every day, so the app has to notice a file
/// that appears without being asked.
pub fn start_watcher(app: tauri::AppHandle, data_dir: PathBuf) -> AppResult<()> {
    let dir = themes_dir(&data_dir);
    std::fs::create_dir_all(&dir)?;
    std::thread::spawn(move || {
        let (sender, receiver) = std::sync::mpsc::channel();
        let Ok(mut watcher) = notify::recommended_watcher(move |event| {
            let _ = sender.send(event);
        }) else {
            return;
        };
        if watcher
            .watch(&dir, notify::RecursiveMode::Recursive)
            .is_err()
        {
            return;
        }
        let mut last = std::time::Instant::now() - std::time::Duration::from_secs(5);
        while let Ok(Ok(event)) = receiver.recv() {
            if !matches!(
                event.kind,
                notify::EventKind::Create(_)
                    | notify::EventKind::Modify(_)
                    | notify::EventKind::Remove(_)
            ) {
                continue;
            }
            // A file that is written arrives in several pieces; the frontend
            // is told once the dust has settled.
            let now = std::time::Instant::now();
            if now.duration_since(last) < std::time::Duration::from_millis(300) {
                continue;
            }
            last = now;
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.emit("themes://changed", ());
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_identifier_comes_from_the_file_name() {
        assert_eq!(theme_id("my-theme.json"), "my-theme");
        assert_eq!(theme_id("solarized_dark.json"), "solarized_dark");
        assert_eq!(theme_id("my theme.json"), "my-theme");
        assert_eq!(theme_id("folder/my-theme.json"), "my-theme");
    }

    #[test]
    fn the_name_of_a_theme_is_the_name_of_the_file() {
        assert_eq!(
            display_name("my-theme.json", "{ \"name\": \"My Theme\" }"),
            "My Theme"
        );
        assert_eq!(display_name("my-theme.json", "{}"), "my-theme");
    }

    #[test]
    fn a_theme_is_a_colour_theme_or_an_icon_theme() {
        assert_eq!(theme_type("{ \"tokenColors\": [] }"), "color");
        assert_eq!(theme_type("{ \"iconDefinitions\": {} }"), "icon");
    }

    #[test]
    fn a_file_of_the_themes_folder_may_not_walk_out_of_it() {
        let root =
            std::env::temp_dir().join(format!("dirdeck-themes-sandbox-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("inner")).unwrap();
        std::fs::write(root.join("inner/theme.json"), "{}").unwrap();

        assert!(resolve_in_themes(&root, "inner/theme.json").is_some());
        assert!(resolve_in_themes(&root, "../secret.json").is_none());
        assert!(resolve_in_themes(&root, "inner/../../secret.json").is_none());
        assert!(resolve_in_themes(&root, "").is_none());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn every_shipped_theme_is_present() {
        let files = shipped_files();
        for (_, _, file, theme_type) in SHIPPED {
            // The colour themes are part of the binary; the icon theme comes
            // with the resources of the app.
            if theme_type == "color" {
                assert!(files.contains_key(file), "{file} is missing");
            }
        }
        assert!(files.contains_key("dark_vs.json"));
        assert!(files.contains_key("light_vs.json"));
    }

    #[test]
    fn the_includes_of_the_shipped_themes_are_present() {
        let files = shipped_files();
        for (_, _, file, _) in SHIPPED {
            let content = files.get(file).copied().unwrap_or_default();
            let Some(name) = include_of(content) else {
                continue;
            };
            assert!(
                files.contains_key(name.as_str()),
                "{file} includes {name}, which is not there"
            );
        }
    }

    /// The file another theme includes, if it includes one.
    fn include_of(content: &str) -> Option<String> {
        let index = content.find("\"include\"")?;
        let rest = content[index + 9..].trim_start();
        let rest = rest.strip_prefix(':')?.trim_start();
        let rest = rest.strip_prefix('"')?;
        let name = rest.split('"').next()?;
        Some(name.trim_start_matches("./").to_string())
    }

    #[test]
    fn a_theme_of_the_user_is_copied_into_the_themes_directory() {
        let root = std::env::temp_dir().join(format!("dirdeck-themes-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let source = root.join("community.json");
        std::fs::write(&source, "{ \"name\": \"Community\", \"tokenColors\": [] }").unwrap();
        let dir = root.join("themes");

        let entry = install_theme_file(&source, &dir, &[]).unwrap();
        assert_eq!(entry.id, "community");
        assert_eq!(entry.name, "Community");
        assert_eq!(entry.origin, "user");
        assert_eq!(entry.theme_type, "color");
        assert!(dir.join("community").join("community.json").is_file());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn the_files_of_an_icon_theme_keep_their_layout() {
        let root = std::env::temp_dir().join(format!("dirdeck-icons-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let source_dir = root.join("source");
        std::fs::create_dir_all(source_dir.join("fileicons")).unwrap();
        std::fs::create_dir_all(source_dir.join("fonts")).unwrap();
        let theme = source_dir.join("fileicons/theme.json");
        std::fs::write(&theme, "{ \"iconDefinitions\": {} }").unwrap();
        let font = source_dir.join("fonts/icons.woff");
        std::fs::write(&font, b"font").unwrap();
        let dir = root.join("themes");

        let entry = install_theme_file(&theme, &dir, &[font.display().to_string()]).unwrap();

        // The theme keeps the place it had, so a reference that walks out of
        // its own folder still finds the font.
        assert_eq!(entry.file, "fileicons/theme.json");
        assert_eq!(entry.theme_type, "icon");
        let folder = dir.join(&entry.id);
        assert!(folder.join("fileicons/theme.json").is_file());
        assert!(folder.join("fonts/icons.woff").is_file());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_theme_may_live_in_a_folder_of_its_own() {
        let root =
            std::env::temp_dir().join(format!("dirdeck-theme-folder-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let folder = themes_dir(&root).join("community/fileicons");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::create_dir_all(themes_dir(&root).join("community/fonts")).unwrap();
        std::fs::write(
            folder.join("theme.json"),
            "{ \"name\": \"Community Icons\", \"iconDefinitions\": {} }",
        )
        .unwrap();
        // A file that belongs to the theme is not a theme of its own.
        std::fs::write(
            themes_dir(&root).join("community/package.json"),
            "{ \"name\": \"The package\" }",
        )
        .unwrap();

        let themes = list_themes_in(&root);
        let community = themes
            .iter()
            .find(|theme| theme.id == "theme")
            .expect("the theme is missing");
        assert_eq!(community.file, "community/fileicons/theme.json");
        assert_eq!(community.theme_type, "icon");
        // Only the theme itself is a theme of the user; the file that belongs
        // to it is not.
        assert_eq!(
            themes.iter().filter(|theme| theme.origin == "user").count(),
            1
        );

        // The file of the theme is read through its path.
        assert!(read_theme_file_in(&root, "community/fileicons/theme.json").is_some());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn the_themes_of_the_user_are_listed_next_to_the_shipped_ones() {
        let root = std::env::temp_dir().join(format!("dirdeck-theme-list-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(themes_dir(&root)).unwrap();
        std::fs::write(
            themes_dir(&root).join("community.json"),
            "{ \"name\": \"Community Theme\", \"tokenColors\": [] }",
        )
        .unwrap();

        let themes = list_themes_in(&root);
        let community = themes
            .iter()
            .find(|theme| theme.id == "community")
            .expect("the theme of the user is missing");
        assert_eq!(community.name, "Community Theme");
        assert_eq!(community.origin, "user");
        assert_eq!(community.theme_type, "color");
        assert!(themes.iter().any(|theme| theme.origin == "shipped"));

        // The file of the user is read.
        let content = read_theme_file_in(&root, "community.json").unwrap();
        assert!(content.contains("Community Theme"));

        // A file of the shipped themes is read as well.
        assert!(read_theme_file_in(&root, "dark_plus.json").is_some());

        // A name that is not a name is refused.
        assert!(read_theme_file_in(&root, "../secret.json").is_none());

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_theme_of_the_user_may_replace_a_shipped_one() {
        let root =
            std::env::temp_dir().join(format!("dirdeck-theme-shadow-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(themes_dir(&root)).unwrap();
        std::fs::write(
            themes_dir(&root).join("monokai.json"),
            "{ \"name\": \"My Monokai\", \"tokenColors\": [] }",
        )
        .unwrap();

        let themes = list_themes_in(&root);
        let monokai = themes
            .iter()
            .find(|theme| theme.id == "monokai")
            .expect("the theme is missing");
        assert_eq!(monokai.origin, "user");
        assert_eq!(monokai.name, "My Monokai");
        // The shipped theme is not listed a second time.
        assert_eq!(
            themes.iter().filter(|theme| theme.id == "monokai").count(),
            1
        );

        // The file of the user wins over the shipped one.
        let content = read_theme_file_in(&root, "monokai.json").unwrap();
        assert!(content.contains("My Monokai"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_file_that_is_not_a_theme_is_refused() {
        let root = std::env::temp_dir().join(format!("dirdeck-themes-bad-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let source = root.join("notes.json");
        std::fs::write(&source, "{ \"hello\": \"world\" }").unwrap();

        let error = install_theme_file(&source, &root.join("themes"), &[]).unwrap_err();
        assert_eq!(error.code, "invalid_argument");

        let _ = std::fs::remove_dir_all(&root);
    }
}
