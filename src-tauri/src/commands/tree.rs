//! Commands that browse and change the file system.

use crate::app_state::AppState;
use crate::error::{AppError, AppResult};
use crate::files;
use crate::git::{self, display_path, now_ms};
use crate::git_exec;
use crate::git_ops;
use crate::git_view;
use crate::models::{
    DirEntry, EditorInfo, FilePreview, GitOperation, ImagePreview, NodeKind, OpenWithApp,
    OperationRecord, PdfPreview,
};
use crate::platform::path_for_comparison;
use crate::scan;
use crate::scope::{self, Access};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tauri::State;

use super::join_error;

fn list_dir_impl(state: &AppState, path: &str) -> AppResult<Vec<DirEntry>> {
    // The scope check follows the shared policy, so a worktree outside the
    // registered roots can be browsed as well.
    let canonical_path = state.ensure_in_scope(path)?;
    let prefs = state.prefs.read().unwrap().clone();
    let cache = state
        .owner_root(&canonical_path)
        .and_then(|root| state.scans.read().unwrap().get(&root.id).cloned());
    scan::list_dir(&canonical_path, &prefs, cache.as_deref())
}

#[tauri::command]
pub fn list_dir(state: State<'_, AppState>, path: String) -> AppResult<Vec<DirEntry>> {
    list_dir_impl(&state, &path)
}

#[tauri::command]
pub fn refresh_path(state: State<'_, AppState>, path: String) -> AppResult<Vec<DirEntry>> {
    list_dir_impl(&state, &path)
}

#[tauri::command]
pub fn create_directory(
    state: State<'_, AppState>,
    parent: String,
    name: String,
) -> AppResult<String> {
    // Creating an entry is a write, so the parent has to be writable.
    let parent = scope::resolve(&state, &parent, Access::Write)?;
    if !parent.is_dir() {
        return Err(AppError::invalid_argument("The parent is not a directory"));
    }
    let name = validate_entry_name(&name)?;
    let target = parent.join(name);
    if std::fs::symlink_metadata(&target).is_ok() {
        return Err(AppError::invalid_argument(
            "A file or directory with that name already exists",
        ));
    }
    std::fs::create_dir(&target).map_err(AppError::from)?;
    Ok(display_path(&target))
}

#[tauri::command]
pub fn rename_path(
    state: State<'_, AppState>,
    path: String,
    new_name: String,
) -> AppResult<String> {
    let source = scope::resolve_entry(&state, &path, Access::Write)?;
    block_registered_root(&state, &source)?;
    let parent = source
        .parent()
        .ok_or_else(|| AppError::invalid_argument("Cannot rename this path"))?;
    let name = validate_entry_name(&new_name)?;
    let target = parent.join(name);
    if source == target {
        return Ok(display_path(&source));
    }
    if std::fs::symlink_metadata(&target).is_ok() {
        return Err(AppError::invalid_argument(
            "A file or directory with that name already exists",
        ));
    }
    std::fs::rename(&source, &target).map_err(AppError::from)?;
    state.status_cache.clear();
    Ok(display_path(&target))
}

#[tauri::command]
pub async fn duplicate_path(
    state: State<'_, AppState>,
    path: String,
    new_name: String,
) -> AppResult<String> {
    let source = scope::resolve_entry(&state, &path, Access::Write)?;
    block_registered_root(&state, &source)?;
    let parent = source
        .parent()
        .ok_or_else(|| AppError::invalid_argument("Cannot copy this path"))?
        .to_path_buf();
    let name = if new_name.trim().is_empty() {
        let stem = source
            .file_stem()
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_else(|| "copy".into());
        let extension = source
            .extension()
            .map(|value| format!(".{}", value.to_string_lossy()))
            .unwrap_or_default();
        format!("{stem} copy{extension}")
    } else {
        validate_entry_name(&new_name)?
    };
    let target = parent.join(name);
    if std::fs::symlink_metadata(&target).is_ok() {
        return Err(AppError::invalid_argument(
            "A file or directory with that name already exists",
        ));
    }
    let source_for_copy = source.clone();
    let target_for_copy = target.clone();
    tauri::async_runtime::spawn_blocking(move || copy_entry(&source_for_copy, &target_for_copy))
        .await
        .map_err(join_error)??;
    state.status_cache.clear();
    Ok(display_path(&target))
}

#[tauri::command]
pub async fn force_delete_path(state: State<'_, AppState>, path: String) -> AppResult<()> {
    let target = scope::resolve_entry(&state, &path, Access::Write)?;
    block_registered_root(&state, &target)?;
    let detection = git::detect_git(&target);
    let git_bin = state.git_bin();
    let target_for_remove = target.clone();
    tauri::async_runtime::spawn_blocking(move || remove_entry(&target_for_remove))
        .await
        .map_err(join_error)??;

    // The directory is gone, but a linked worktree leaves administrative
    // metadata behind. Best-effort prune keeps Git consistent.
    if let Some(detection) = detection {
        if detection.kind == NodeKind::Worktree {
            if let Some(common) = detection.common_dir.as_deref() {
                let repo = git_view::repo_from_common(common);
                let _ = git_exec::run_str(&git_bin, &repo, &["worktree", "prune"]);
            }
        }
    }

    state.status_cache.clear();
    let record = OperationRecord {
        id: uuid::Uuid::new_v4().to_string(),
        kind: "force_delete".into(),
        target_path: Some(display_path(&target)),
        status: "ok".into(),
        detail: Some("Force deleted without Trash".into()),
        created_at: now_ms(),
    };
    {
        let db = state.db.lock().unwrap();
        let _ = crate::store::record_operation(&db, &record);
    }
    Ok(())
}

#[tauri::command]
pub fn trash_path(state: State<'_, AppState>, path: String) -> AppResult<()> {
    let target = scope::resolve_entry(&state, &path, Access::Write)?;
    block_registered_root(&state, &target)?;

    let key = display_path(&target);
    let prefs = state.prefs.read().unwrap().clone();
    let scan_known: Vec<PathBuf> = {
        let scans = state.scans.read().unwrap();
        let mut found = vec![];
        for cache in scans.values() {
            for family in &cache.families {
                for worktree in &family.worktrees {
                    if !family.bare && !worktree.is_main && !worktree.prunable {
                        found.push(PathBuf::from(&worktree.path));
                    }
                }
            }
        }
        found
    };

    let target_detection = git::detect_git(&target);
    if target_detection
        .as_ref()
        .map(|detection| detection.kind == NodeKind::Worktree)
        .unwrap_or(false)
        || scan_known.iter().any(|path| display_path(path) == key)
    {
        return Err(AppError::new(
            "worktree_requires_git",
            "Linked worktrees must be removed with `git worktree remove`",
        ));
    }

    let mut descendants = discover_linked_worktrees(&target, &prefs);
    descendants.extend(scan_known);
    let normalized_target = path_for_comparison(&target);
    let mut seen = HashSet::new();
    descendants.retain(|path| {
        let path = path_for_comparison(path);
        path.starts_with(normalized_target.as_ref())
            && path != normalized_target
            && seen.insert(path.into_owned())
    });
    descendants.sort_by_key(|path| std::cmp::Reverse(path.as_os_str().len()));

    if !descendants.is_empty() {
        let git_bin = state.git_bin();
        let mut blockers: Vec<String> = vec![];
        for worktree in &descendants {
            match git_view::preflight_worktree(&git_bin, worktree) {
                Ok(preflight) if preflight.safe_to_remove => {}
                Ok(preflight) => blockers.push(format!(
                    "{}: {}",
                    display_path(worktree),
                    if preflight.blockers.is_empty() {
                        "cannot be removed safely".into()
                    } else {
                        preflight.blockers.join(" · ")
                    }
                )),
                Err(err) => blockers.push(format!("{}: {}", display_path(worktree), err.message)),
            }
        }
        if !blockers.is_empty() {
            return Err(AppError::new(
                "worktree_has_uncommitted_changes",
                format!(
                    "Refusing to delete a directory with worktrees that have uncommitted changes:\n{}",
                    blockers.join("\n")
                ),
            ));
        }

        for worktree in &descendants {
            let operation = GitOperation::RemoveWorktree {
                path: display_path(worktree),
                force: false,
            };
            let result = git_ops::execute(&git_bin, &operation)?;
            if !result.ok {
                return Err(AppError::new(
                    "worktree_remove_failed",
                    format!(
                        "Could not remove {} with git worktree remove: {}",
                        display_path(worktree),
                        result.message
                    ),
                ));
            }
        }
    }

    trash::delete(&target).map_err(|err| {
        AppError::new(
            "io_error",
            format!("Could not move {} to Trash: {err}", display_path(&target)),
        )
    })?;

    state.status_cache.clear();
    let record = OperationRecord {
        id: uuid::Uuid::new_v4().to_string(),
        kind: "trash_path".into(),
        target_path: Some(display_path(&target)),
        status: "ok".into(),
        detail: Some(if descendants.is_empty() {
            "Moved to system Trash".into()
        } else {
            format!(
                "Removed {} linked worktree(s) with git worktree remove, then moved the directory to Trash",
                descendants.len()
            )
        }),
        created_at: now_ms(),
    };
    {
        let db = state.db.lock().unwrap();
        let _ = crate::store::record_operation(&db, &record);
    }
    Ok(())
}

#[tauri::command]
pub fn read_file_preview(state: State<'_, AppState>, path: String) -> AppResult<FilePreview> {
    let target = scope::resolve(&state, &path, Access::Read)?;
    files::read_preview(&target)
}

/// Read an image for inline display in the webview.
///
/// The path goes through the same authorisation as every other file
/// operation, so an image can only be previewed from a registered root or a
/// known worktree.
#[tauri::command]
pub fn read_image_preview(state: State<'_, AppState>, path: String) -> AppResult<ImagePreview> {
    let target = scope::resolve(&state, &path, Access::Read)?;
    crate::images::read_image(&target)
}

/// Read a PDF for inline display in the webview.
///
/// The document is inlined as base64 and rendered by PDF.js on the frontend;
/// the backend only checks the header and the size cap.
#[tauri::command]
pub fn read_pdf_preview(state: State<'_, AppState>, path: String) -> AppResult<PdfPreview> {
    let target = scope::resolve(&state, &path, Access::Read)?;
    crate::pdf::read_pdf(&target)
}

#[tauri::command]
pub fn open_file(state: State<'_, AppState>, path: String) -> AppResult<()> {
    let target = scope::resolve(&state, &path, Access::Read)?;
    if !target.is_file() {
        return Err(AppError::invalid_argument(
            "The selected path is not a file",
        ));
    }
    crate::platform::open_file(&target)
}

/// Open an http(s) or mailto link in the system browser.
///
/// This is deliberately narrower than `open_file`: a rendered Markdown or
/// HTML document must never be able to launch an arbitrary scheme.
#[tauri::command]
pub fn open_url(url: String) -> AppResult<()> {
    crate::platform::open_url(&url)
}

#[tauri::command]
pub fn list_editors() -> Vec<EditorInfo> {
    crate::editors::list()
}

#[tauri::command]
pub fn open_in_editor(
    state: State<'_, AppState>,
    path: String,
    editor_id: String,
) -> AppResult<()> {
    let target = scope::resolve(&state, &path, Access::Read)?;
    crate::editors::open(&editor_id, &target)
}

#[tauri::command]
pub fn open_in_terminal(state: State<'_, AppState>, path: String) -> AppResult<()> {
    let canonical_path = scope::resolve(&state, &path, Access::Read)?;
    crate::platform::open_terminal(&canonical_path)
}

#[tauri::command]
pub fn reveal_path(state: State<'_, AppState>, path: String) -> AppResult<()> {
    let canonical_path = scope::resolve(&state, &path, Access::Read)?;
    crate::platform::reveal(&canonical_path)
}

/// The programs that can open a path, each with the icon of the program.
#[tauri::command]
pub fn list_open_with_apps(
    state: State<'_, AppState>,
    path: String,
) -> AppResult<Vec<OpenWithApp>> {
    let canonical_path = scope::resolve(&state, &path, Access::Read)?;
    let prefs = state.prefs.read().unwrap().clone();
    Ok(crate::open_with::list(
        &canonical_path,
        prefs.open_with_apps.as_deref().unwrap_or_default(),
    ))
}

#[tauri::command]
pub fn prepare_open_with_icon(path: String) -> AppResult<String> {
    crate::open_with::prepare_icon(Path::new(&path))
}

/// Prepare the application chosen in the Settings file picker.
#[tauri::command]
pub fn prepare_open_with_application(path: String) -> AppResult<OpenWithApp> {
    crate::open_with::prepare_application(Path::new(&path))
}

/// Open a path with one of the saved programs.
#[tauri::command]
pub fn open_with_app(state: State<'_, AppState>, path: String, app_id: String) -> AppResult<()> {
    let canonical_path = scope::resolve(&state, &path, Access::Read)?;
    let prefs = state.prefs.read().unwrap().clone();
    crate::open_with::open(
        &canonical_path,
        &app_id,
        prefs.open_with_apps.as_deref().unwrap_or_default(),
    )
}

fn discover_linked_worktrees(target: &Path, prefs: &crate::models::Preferences) -> Vec<PathBuf> {
    let matcher = scan::IgnoreMatcher::new(prefs);
    let mut found = vec![];
    let mut stack = vec![(target.to_path_buf(), 0u32)];
    while let Some((dir, depth)) = stack.pop() {
        if dir != target {
            if let Some(detection) = git::detect_git(&dir) {
                if detection.kind == NodeKind::Worktree {
                    found.push(dir);
                }
                // Any Git root is a leaf for this purpose; do not walk its
                // checkout while looking for descendant worktrees.
                continue;
            }
        }
        if depth >= 6 {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if matcher.ignored(&entry.path(), &name) {
                continue;
            }
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_dir() && !file_type.is_symlink() {
                stack.push((entry.path(), depth + 1));
            }
        }
    }
    found
}

fn validate_entry_name(name: &str) -> AppResult<String> {
    let name = name.trim();
    if name.is_empty() || name == "." || name == ".." {
        return Err(AppError::invalid_argument("A file name is required"));
    }
    if name.contains('/') || name.contains('\\') || name.contains('\0') || name.len() > 255 {
        return Err(AppError::invalid_argument(
            "The name cannot contain path separators or exceed 255 bytes",
        ));
    }
    if cfg!(windows) && name.contains(':') {
        return Err(AppError::invalid_argument(
            "A Windows file name cannot contain a colon",
        ));
    }
    Ok(name.to_string())
}

fn block_registered_root(state: &AppState, target: &Path) -> AppResult<()> {
    let roots = state.roots.read().unwrap();
    let target = path_for_comparison(target);
    let mut contains_root = false;
    for root in roots.iter() {
        let root = path_for_comparison(Path::new(&root.path));
        if root == target {
            return Err(AppError::invalid_argument(
                "A registered root cannot be changed from the tree",
            ));
        }
        contains_root |= root.starts_with(target.as_ref());
    }
    if contains_root {
        return Err(AppError::invalid_argument(
            "This directory contains a registered root and cannot be changed",
        ));
    }
    Ok(())
}

fn copy_entry(source: &Path, destination: &Path) -> AppResult<()> {
    let metadata = std::fs::symlink_metadata(source).map_err(AppError::from)?;
    if metadata.file_type().is_symlink() {
        let target = std::fs::read_link(source).map_err(AppError::from)?;
        #[cfg(unix)]
        std::os::unix::fs::symlink(target, destination).map_err(AppError::from)?;
        #[cfg(not(unix))]
        {
            let _ = target;
            return Err(AppError::new(
                "unsupported_platform",
                "Copying symlinks is not supported on this platform",
            ));
        }
        return Ok(());
    }
    if metadata.is_dir() {
        std::fs::create_dir(destination).map_err(AppError::from)?;
        let entries = std::fs::read_dir(source).map_err(AppError::from)?;
        for entry in entries.flatten() {
            copy_entry(&entry.path(), &destination.join(entry.file_name()))?;
        }
        return Ok(());
    }
    std::fs::copy(source, destination).map_err(AppError::from)?;
    Ok(())
}

fn remove_entry(target: &Path) -> AppResult<()> {
    let metadata = std::fs::symlink_metadata(target).map_err(AppError::from)?;
    if metadata.is_dir() && !metadata.file_type().is_symlink() {
        std::fs::remove_dir_all(target).map_err(AppError::from)
    } else {
        std::fs::remove_file(target).map_err(AppError::from)
    }
}

#[cfg(all(test, windows))]
mod windows_tree_scope_tests {
    use super::*;
    use crate::models::{Preferences, Root};

    fn state_with_root(path: String) -> AppState {
        let root = Root {
            id: "root".into(),
            name: "Root".into(),
            path,
            created_at: 0,
            last_opened_at: None,
            sort_order: 0,
        };
        AppState::new(
            rusqlite::Connection::open_in_memory().unwrap(),
            vec![root],
            Preferences::default(),
            std::env::temp_dir(),
            None,
        )
    }

    #[test]
    fn lists_a_saved_drive_root() {
        let temp = tempfile::tempdir().unwrap();
        let canonical = temp.path().canonicalize().unwrap();
        let drive = canonical.ancestors().last().unwrap();
        let saved = display_path(drive);
        assert!(saved.ends_with(":/"), "{saved}");
        assert_ne!(Path::new(&saved), drive);
        let state = state_with_root(saved.clone());

        list_dir_impl(&state, &saved).unwrap();
        list_dir_impl(&state, &saved.to_ascii_lowercase()).unwrap();
        assert_eq!(state.owner_root(&canonical).unwrap().id, "root");
    }

    #[test]
    fn lists_a_saved_subdirectory_and_preserves_scope() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("Workspace");
        let child = root.join("Child");
        let sibling = temp.path().join("Workspace-other");
        let git_dir = root.join(".GIT");
        for dir in [&child, &sibling, &git_dir] {
            std::fs::create_dir_all(dir).unwrap();
        }
        let canonical = root.canonicalize().unwrap();
        let saved = display_path(&canonical);
        let state = state_with_root(saved.clone());

        let entries = list_dir_impl(&state, &saved).unwrap();
        let listed_child = entries.iter().find(|entry| entry.name == "Child").unwrap();
        list_dir_impl(&state, &listed_child.path).unwrap();
        assert_eq!(state.owner_root(&canonical).unwrap().id, "root");
        for denied in [sibling, git_dir] {
            let error = list_dir_impl(&state, &display_path(&denied)).unwrap_err();
            assert_eq!(error.code, "path_out_of_scope");
        }
        let error = block_registered_root(&state, &canonical).unwrap_err();
        assert_eq!(error.code, "invalid_argument");
        assert!(validate_entry_name("name:stream").is_err());
    }

    #[test]
    fn compares_windows_drive_and_network_path_prefixes() {
        let drive_root = path_for_comparison(Path::new("D:/"));
        assert!(Path::new(r"\\?\D:\app").starts_with(drive_root.as_ref()));

        let canonical_share = Path::new(r"\\?\UNC\server\share\Workspace");
        let stored = display_path(canonical_share);
        assert_eq!(stored, "//server/share/Workspace");
        assert_eq!(
            path_for_comparison(Path::new(&stored)).as_ref(),
            canonical_share
        );
    }
}
